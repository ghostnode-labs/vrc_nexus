// GhostNode – schlanke Tanz-Station für VRChat-Welten (UdonSharp 1.x, Unity 2022.3 + VRChat Worlds SDK). Eigene Umsetzung.
// Konzept studiert (kein Code übernommen): Booth-Asset „VRC_MikuMikuDanceStation“ (Aparche) – Start über Serverzeit,
// Nachstarten für Spätere, Augenhöhe setzen/zurücksetzen, NPC-Vorschau, Tracking-Rückgabe über eine eigene Station.
//
// Ablauf:
//  - Spieler:innen melden sich an einer Position an (Interact am Sitz, Skript NexusDanceSeat) – rein lokal.
//  - Wer „Start“ drückt, wird Besitzer:in und setzt eine synchronisierte Startzeit (Serverzeit + Vorlauf).
//  - Jeder Client startet Musik und Welt-Animatoren (Kamera, Requisite, NPCs) zur selben Lied-Zeit; Spätere und hängende
//    Clients springen zur verstrichenen Zeit (Toleranz catchUpTolerance, Standard 0,5 s).
//  - Angemeldete setzen kurz vor dem Start ihre Augenhöhe auf die Norm-Höhe des Tanzes und setzen sich zur Startzeit in
//    ihre Station (deren Controller spielt den Tanz ab dem Hinsetzen). Danach wird die gemerkte Höhe zurückgestellt.
//  - Tracking kommt zurück: am Ende des Clips (Controller-State „Ende“), beim Verlassen der Station (Reset-Station) und
//    über den Knopf „Steuerung zurück“ (ReturnControl).
// Grenzen (ehrlich): Jede:r spielt die Bewegung auf dem eigenen PC ab; die Welt verteilt nur die Startzeit. Ping und
// PC-Last erzeugen Versatz, den keine Welt ganz beheben kann. Der Tanz eines Avatars beginnt auf jedem Client in dem
// Moment, in dem dieser Client das Hinsetzen sieht (≈ halber Ping) – wer die Instanz erst während des Tanzes betritt,
// sieht die Tänzer:innen deshalb versetzt (Musik, Kamera und NPCs springen dagegen an die richtige Stelle).
using UdonSharp;
using UnityEngine;
using TMPro;
using VRC.SDKBase;

namespace GhostNode.Dance
{
    [UdonBehaviourSyncMode(BehaviourSyncMode.Manual)]
    public class NexusDanceStation : UdonSharpBehaviour
    {
        [Header("Positionen")]
        [Tooltip("Ein Sitz je Tanzposition (Objekt mit VRCStation + NexusDanceSeat, Controller Station_<n> aus dem Export).")]
        public NexusDanceSeat[] seats;
        [Tooltip("Station mit dem Controller TrackingReset aus dem Export – stellt Kopf/Hände/Füße wieder auf Tracking. Steht am Bühnenrand.")]
        public VRCStation resetStation;

        [Header("Lied")]
        [Tooltip("Musik (Play On Awake aus, Loop aus).")]
        public AudioSource music;
        [Tooltip("Länge des Tanzes in Sekunden (vom Tanz-Import eingetragen). 0 = Länge der Musik.")]
        public float duration = 0f;
        [Tooltip("Sekunden zwischen „Start“ und Tanzbeginn (Zeit für die Übertragung).")]
        public float preRollSeconds = 3f;
        [Tooltip("Ab dieser Abweichung (Sekunden) wird nachgestellt.")]
        public float catchUpTolerance = 0.5f;

        [Header("Welt-Animationen (Controller aus dem Export, Standard-State „Idle“)")]
        public Animator cameraAnimator;
        public string cameraState = "Camera Motion";
        public Animator propAnimator;
        public string propState = "Prop Motion";
        public string npcState = "Motion";
        public string idleState = "Idle";

        [Header("Größe")]
        [Tooltip("Vor dem Tanz die Augenhöhe auf die Norm-Höhe setzen und danach zurückstellen.")]
        public bool adjustEyeHeight = true;
        [Tooltip("Norm-Augenhöhe des Tanzes in Metern (vom Tanz-Import eingetragen).")]
        public float normEyeHeight = 1.49f;

        [Header("Bedienung")]
        [Tooltip("Aus = nur Instanz-Master oder aktuelle:r Besitzer:in darf starten/stoppen.")]
        public bool anyoneCanStart = true;
        [Tooltip("Leere Positionen tanzen als NPC-Vorschau mit (NPC-Objekt am Sitz).")]
        public bool npcPreview = true;
        [Tooltip("Optional: Status-Anzeige")]
        public TextMeshProUGUI statusText;

        [UdonSynced] private int _syncStartMs;
        [UdonSynced] private bool _syncPlaying;

        private int _curStart;
        private bool _hasStart;
        private int _phase;            // 0 aus, 1 Vorlauf, 2 läuft, 3 fertig
        private float _clock;          // lokale Uhr der Welt-Animatoren (Sekunden im Lied)
        private float _nextCheck;
        private int _myPos = -1;       // angemeldete Position (lokal)
        private bool _seated;
        private int _seatedPos = -1;
        private bool _seatTried;
        private bool _eyeChanged;
        private float _savedEye;
        private bool _inReset;

        private void Start()
        {
            for (int i = 0; i < seats.Length; i++) if (seats[i] != null) seats[i].index = i;
            _UpdateNpcs();
            _Status("Bereit");
        }

        // ------------------------------------------------------------------ Knöpfe (UI-Button → SendCustomEvent)
        public void DanceStart()
        {
            if (!_CanControl()) { _Status("Nur Master/Besitzer:in darf starten."); return; }
            Networking.SetOwner(Networking.LocalPlayer, gameObject);
            _syncStartMs = Networking.GetServerTimeInMilliseconds() + (int)(Mathf.Max(1f, preRollSeconds) * 1000f);
            _syncPlaying = true;
            RequestSerialization();
            _Apply();
        }

        public void DanceStop()
        {
            if (!_CanControl()) { _Status("Nur Master/Besitzer:in darf stoppen."); return; }
            Networking.SetOwner(Networking.LocalPlayer, gameObject);
            _syncPlaying = false;
            RequestSerialization();
            _Apply();
        }

        /// <summary>„Steuerung zurück“: verlässt die Station und stellt Tracking + Augenhöhe zurück.</summary>
        public void ReturnControl()
        {
            VRCPlayerApi me = Networking.LocalPlayer;
            if (_seated && _seatedPos >= 0 && seats[_seatedPos] != null && seats[_seatedPos].station != null)
            {
                seats[_seatedPos].station.ExitStation(me); // OnStationExited → _SeatExited → Reset
                return;
            }
            _myPos = -1;
            _RestoreEye();
            _UseReset();
            _Status("Steuerung zurückgegeben.");
        }

        public void ToggleNpc()
        {
            npcPreview = !npcPreview;
            _UpdateNpcs();
            if (_phase == 2) _SyncNpcs(_Elapsed());
        }

        // ------------------------------------------------------------------ Netz
        public override void OnDeserialization() { _Apply(); }

        public override void OnOwnershipTransferred(VRCPlayerApi player)
        {
            // Neue:r Besitzer:in räumt auf, falls das Lied schon vorbei ist
            if (player != null && player.isLocal && _syncPlaying && _phase == 3) { _syncPlaying = false; RequestSerialization(); }
        }

        private bool _CanControl()
        {
            return anyoneCanStart || Networking.IsMaster || Networking.IsOwner(gameObject);
        }

        private void _Apply()
        {
            if (!_syncPlaying) { if (_phase != 0) _StopLocal("Gestoppt."); _phase = 0; _hasStart = false; return; }
            if (_hasStart && _syncStartMs == _curStart) return;
            _hasStart = true;
            _curStart = _syncStartMs;
            _phase = 1;
            _seatTried = false;
        }

        private float _Elapsed()
        {
            return (Networking.GetServerTimeInMilliseconds() - _curStart) * 0.001f;
        }

        private float _Length()
        {
            if (duration > 0f) return duration;
            if (music != null && music.clip != null) return music.clip.length;
            return 0f;
        }

        // ------------------------------------------------------------------ Ablauf
        private void Update()
        {
            if (_phase == 0 || _phase == 3) return;
            float e = _Elapsed();
            float len = _Length();

            if (_myPos >= 0 && !_seated && !_seatTried)
            {
                if (e >= -1f && adjustEyeHeight) _SetEye();
                if (e >= 0f)
                {
                    _seatTried = true;
                    if (e <= catchUpTolerance) _SeatAt(_myPos);
                    else { _RestoreEye(); _Status("Zu spät angekommen – du tanzt beim nächsten Start mit."); }
                }
            }

            if (e < 0f) { _Status("Start in " + Mathf.CeilToInt(-e) + " s"); return; }
            if (len > 0f && e >= len) { _Finish(); return; }
            if (_phase == 1) { _phase = 2; _JumpTo(e); _Status("Tanz läuft"); return; }

            _clock += Time.deltaTime;
            if (Time.time < _nextCheck) return;
            _nextCheck = Time.time + 0.25f;
            if (Mathf.Abs(e - _clock) > catchUpTolerance) { _JumpTo(e); return; }
            if (music != null && music.clip != null)
            {
                if (!music.isPlaying && e < music.clip.length - 0.1f) _PlayMusic(e);
                else if (music.isPlaying && Mathf.Abs(music.time - e) > catchUpTolerance) music.time = Mathf.Clamp(e, 0f, music.clip.length - 0.05f);
            }
        }

        private void _JumpTo(float e)
        {
            _clock = e;
            _PlayMusic(e);
            _PlayAnim(cameraAnimator, cameraState, e);
            _PlayAnim(propAnimator, propState, e);
            _SyncNpcs(e);
        }

        private void _SyncNpcs(float e)
        {
            for (int i = 0; i < seats.Length; i++)
                if (seats[i] != null && seats[i].npcAnimator != null && seats[i].npc != null && seats[i].npc.activeSelf) _PlayAnim(seats[i].npcAnimator, npcState, e);
        }

        private void _PlayMusic(float e)
        {
            if (music == null || music.clip == null) return;
            if (e >= music.clip.length - 0.05f) { music.Stop(); return; }
            music.time = Mathf.Max(0f, e);
            if (!music.isPlaying) music.Play();
        }

        private void _PlayAnim(Animator a, string state, float e)
        {
            if (a == null || !a.gameObject.activeInHierarchy) return;
            float len = _Length();
            a.Play(state, 0, len > 0f ? Mathf.Clamp01(e / len) : 0f);
        }

        private void _Finish()
        {
            _StopLocal("Tanz beendet.");
            _phase = 3;
            if (Networking.IsOwner(gameObject)) { _syncPlaying = false; RequestSerialization(); }
        }

        private void _StopLocal(string msg)
        {
            if (music != null) music.Stop();
            _PlayAnim(cameraAnimator, idleState, 0f);
            _PlayAnim(propAnimator, idleState, 0f);
            for (int i = 0; i < seats.Length; i++)
                if (seats[i] != null && seats[i].npcAnimator != null) _PlayAnim(seats[i].npcAnimator, idleState, 0f);
            _phase = 0;
            _UpdateNpcs();
            if (_seated && _seatedPos >= 0 && seats[_seatedPos] != null && seats[_seatedPos].station != null)
                seats[_seatedPos].station.ExitStation(Networking.LocalPlayer); // → _SeatExited stellt alles zurück
            else _RestoreEye();
            _Status(msg);
        }

        // ------------------------------------------------------------------ Sitze (von NexusDanceSeat)
        public void _Join(int index)
        {
            if (_seated) { _Status("Du tanzt gerade – erst „Steuerung zurück“."); return; }
            if (index < 0 || index >= seats.Length) return;
            if (seats[index] != null && seats[index].occupied) { _Status("Position " + (index + 1) + " ist besetzt."); return; }
            if (_myPos == index) { _myPos = -1; _RestoreEye(); _Status("Abgemeldet."); return; }
            _myPos = index;
            if (_phase == 2) _Status("Angemeldet für Position " + (index + 1) + " – der Tanz läuft schon, du bist beim nächsten Start dabei.");
            else _Status("Angemeldet für Position " + (index + 1) + " – du setzt dich beim Start automatisch.");
        }

        public void _SeatEntered(int index, VRCPlayerApi player)
        {
            if (player != null && player.isLocal) { _seated = true; _seatedPos = index; }
            _UpdateNpcs();
        }

        public void _SeatExited(int index, VRCPlayerApi player)
        {
            _UpdateNpcs();
            if (player != null && player.isLocal && _seatedPos == index)
            {
                _seated = false; _seatedPos = -1; _myPos = -1;
                _RestoreEye();
                _UseReset();
                _Status("Steuerung zurückgegeben.");
            }
            if (_phase == 2) _SyncNpcs(_Elapsed()); // wieder sichtbare NPCs an die richtige Stelle
        }

        private void _SeatAt(int index)
        {
            if (seats[index] == null || seats[index].station == null || seats[index].occupied) { _RestoreEye(); _Status("Position " + (index + 1) + " ist besetzt."); return; }
            seats[index].station.UseStation(Networking.LocalPlayer);
        }

        private void _UpdateNpcs()
        {
            for (int i = 0; i < seats.Length; i++)
            {
                if (seats[i] == null || seats[i].npc == null) continue;
                seats[i].npc.SetActive(npcPreview && _phase != 0 && !seats[i].occupied);
            }
        }

        // ------------------------------------------------------------------ Tracking-Rückgabe
        private void _UseReset()
        {
            if (resetStation == null || _inReset) return;
            _inReset = true;
            resetStation.UseStation(Networking.LocalPlayer);
            SendCustomEventDelayedSeconds(nameof(_ResetExit), 0.75f);
        }

        public void _ResetExit()
        {
            if (resetStation != null) resetStation.ExitStation(Networking.LocalPlayer);
            _inReset = false;
        }

        // ------------------------------------------------------------------ Augenhöhe
        private void _SetEye()
        {
            if (!adjustEyeHeight || normEyeHeight <= 0f) return;
            VRCPlayerApi me = Networking.LocalPlayer;
            if (!_eyeChanged) { _savedEye = me.GetAvatarEyeHeightAsMeters(); _eyeChanged = true; }
            if (Mathf.Abs(me.GetAvatarEyeHeightAsMeters() - normEyeHeight) > 0.005f) me.SetAvatarEyeHeightByMeters(normEyeHeight);
        }

        private void _RestoreEye()
        {
            if (!_eyeChanged) return;
            _eyeChanged = false;
            if (_savedEye > 0f) Networking.LocalPlayer.SetAvatarEyeHeightByMeters(_savedEye);
        }

        private void _Status(string s)
        {
            if (statusText != null && statusText.text != s) statusText.text = s;
        }
    }
}
