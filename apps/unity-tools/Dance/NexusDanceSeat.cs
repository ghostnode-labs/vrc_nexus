// GhostNode – ein Sitz (Tanzposition) der NexusDanceStation (UdonSharp 1.x). Eigene Umsetzung.
// Liegt auf demselben Objekt wie die VRCStation (Station-Ereignisse kommen nur dort an). Interact = an dieser Position
// anmelden/abmelden; das Hinsetzen macht die Station selbst zur Startzeit. Meldet Betreten/Verlassen an die Station
// (auch für fremde Spieler:innen → NPC-Vorschau ausblenden).
using UdonSharp;
using UnityEngine;
using VRC.SDKBase;

namespace GhostNode.Dance
{
    [UdonBehaviourSyncMode(BehaviourSyncMode.None)]
    public class NexusDanceSeat : UdonSharpBehaviour
    {
        [Tooltip("Die Station (Steuerung)")]
        public NexusDanceStation main;
        [Tooltip("VRCStation dieses Sitzes (Animator Controller: Station_<n> aus dem Export, Disable Station Exit aus).")]
        public VRCStation station;
        [Tooltip("Optional: NPC-Vorschau-Figur für diese Position (Humanoid mit Animator, Controller NPC_<n>).")]
        public GameObject npc;
        public Animator npcAnimator;
        [HideInInspector] public int index;
        [HideInInspector] public bool occupied;

        public override void Interact()
        {
            if (main != null) main._Join(index);
        }

        public override void OnStationEntered(VRCPlayerApi player)
        {
            occupied = true;
            if (main != null) main._SeatEntered(index, player);
        }

        public override void OnStationExited(VRCPlayerApi player)
        {
            occupied = false;
            if (main != null) main._SeatExited(index, player);
        }
    }
}
