'use strict';
/* 9.5.2 – Eingebaute Dialoge statt prompt()/confirm()/alert(): Electron unterstützt window.prompt() nicht (gibt nichts zurück), confirm()/alert()
 * blockieren und sind unformatiert. Eigene Umsetzung, keine Bibliothek.
 *   UI.ask(text, { value, placeholder, multiline, maxLength, okLabel })  → Promise<string|null>   (null = abgebrochen)
 *          mit choice: { label, options: [[wert, text], …] } zusätzlich eine Auswahl            → Promise<{ text, choice }|null>
 *   UI.confirmAsk(text, { danger, okLabel })                             → Promise<boolean>
 *   UI.notice(text)                                                      → Promise<void>
 * Fenster liegt zwischen den Seitenleisten (--side-l/--side-r), unterhalb der Kopfzeile (Panik-Knopf bleibt frei), Fokusfalle, Esc = abbrechen,
 * Enter = OK (mehrzeilig: Strg+Enter), Fokus kehrt zum Auslöser zurück. Panik (nexus-nsfw-off / Panik-Knopf) schließt offene Dialoge als „abgebrochen“. */
(function () {
    const T = s => (window.t ? window.t(s) : s);
    const stack = [];
    let seq = 0;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function headBottom() {
        const h = document.querySelector('.vx-head-r');
        const hd = (h && h.closest('header, .vx-head, .vx-bar')) || h;
        if (!hd) return 0;
        const r = hd.getBoundingClientRect();
        return r.height > 0 && r.top < 80 ? Math.max(0, Math.round(r.bottom)) : 0;
    }
    function focusables(root) {
        return Array.from(root.querySelectorAll('button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])')).filter(e => !e.disabled && e.getClientRects().length);
    }
    function open(kind, message, o) {
        o = o || {};
        return new Promise(resolve => {
            const id = 'nxdlg' + (++seq), prev = document.activeElement;
            const ov = document.createElement('div');
            ov.className = 'nx-dlg-overlay';
            const rs = document.documentElement.style;
            if (window.innerWidth >= 900) { ov.style.left = rs.getPropertyValue('--side-l') || '0px'; ov.style.right = rs.getPropertyValue('--side-r') || '0px'; }
            ov.style.top = headBottom() + 'px';
            const ok = o.okLabel || (kind === 'confirm' ? T('Bestätigen') : T('OK'));
            const ml = o.maxLength ? ' maxlength="' + (+o.maxLength) + '"' : '', ph = o.placeholder ? ' placeholder="' + esc(T(o.placeholder)) + '"' : '';
            const field = kind !== 'ask' ? '' : o.multiline
                ? '<textarea class="nx-dlg-in" id="' + id + 'f" rows="5"' + ml + ph + '></textarea>'
                : '<input class="nx-dlg-in" id="' + id + 'f" type="text" autocomplete="off"' + ml + ph + '>';
            const pick = kind === 'ask' && o.choice ? '<label class="nx-dlg-pick"><span>' + esc(T(o.choice.label)) + '</span><select class="nx-dlg-sel">' + o.choice.options.map(([v, l]) => '<option value="' + esc(v) + '">' + esc(T(l)) + '</option>').join('') + '</select></label>' : '';
            ov.innerHTML = '<div class="nx-dlg" role="' + (kind === 'confirm' && o.danger ? 'alertdialog' : 'dialog') + '" aria-modal="true" aria-labelledby="' + id + 't">'
                + '<div class="nx-dlg-msg" id="' + id + 't"></div>' + pick + field
                + '<div class="nx-dlg-btns">'
                + (kind === 'notice' ? '' : '<button type="button" class="btn nx-dlg-cancel">' + esc(T('Abbrechen')) + '</button>')
                + '<button type="button" class="btn ' + (o.danger ? 'btn-danger' : 'btn-gold') + ' nx-dlg-ok">' + esc(ok) + '</button></div></div>';
            ov.querySelector('.nx-dlg-msg').textContent = T(String(message == null ? '' : message));   // reiner Text, nie HTML
            document.body.appendChild(ov);
            const box = ov.firstChild, inp = ov.querySelector('.nx-dlg-in'), sel = ov.querySelector('.nx-dlg-sel'), okB = ov.querySelector('.nx-dlg-ok');
            if (inp) inp.value = o.value == null ? '' : String(o.value);
            let done = false;
            const entry = { close: null };
            const cancelVal = kind === 'ask' ? null : kind === 'confirm' ? false : undefined;
            const finish = val => {
                if (done) return; done = true;
                document.removeEventListener('keydown', onKey, true);
                const i = stack.indexOf(entry); if (i >= 0) stack.splice(i, 1);
                ov.remove();
                try { if (prev && prev.focus && document.contains(prev)) prev.focus(); } catch (e) { /* Auslöser weg */ }
                resolve(val);
            };
            const accept = () => finish(kind === 'ask' ? (sel ? { text: inp.value, choice: sel.value } : inp.value) : kind === 'confirm' ? true : undefined);
            entry.close = () => finish(cancelVal);
            function onKey(e) {
                if (stack[stack.length - 1] !== entry) return;   // nur der oberste Dialog reagiert
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(cancelVal); return; }
                if (e.key === 'Enter' && !e.isComposing) {
                    const multi = inp && inp.tagName === 'TEXTAREA';
                    const onCancel = document.activeElement && document.activeElement.classList.contains('nx-dlg-cancel');
                    if (multi ? (e.ctrlKey || e.metaKey) : !onCancel) { e.preventDefault(); e.stopPropagation(); accept(); }
                    return;
                }
                if (e.key === 'Tab') {   // Fokusfalle
                    const f = focusables(box); if (!f.length) { e.preventDefault(); return; }
                    const a = document.activeElement, first = f[0], last = f[f.length - 1];
                    if (!box.contains(a)) { e.preventDefault(); first.focus(); }
                    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
                    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
                }
            }
            document.addEventListener('keydown', onKey, true);
            ov.addEventListener('click', e => {
                if (e.target.closest('.nx-dlg-ok')) accept();
                else if (e.target.closest('.nx-dlg-cancel') || (e.target === ov && kind !== 'notice')) finish(cancelVal);
            });
            stack.push(entry);
            (inp || (kind === 'confirm' && o.danger ? ov.querySelector('.nx-dlg-cancel') : okB)).focus();   // gefährliche Bestätigung: Fokus zuerst auf „Abbrechen“
            if (inp && inp.select) inp.select();
        });
    }
    function closeAll() { stack.slice().forEach(e => e.close()); }
    document.addEventListener('nexus-nsfw-off', closeAll);   // Panik: Dialoge als „abgebrochen“ schließen
    document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#hdPanic, [data-panic]')) closeAll(); }, true);

    window.UI = Object.assign(window.UI || {}, {
        ask: (message, o) => open('ask', message, o),
        confirmAsk: (message, o) => open('confirm', message, o),
        notice: message => open('notice', message),
        closeDialogs: closeAll
    });
}());
