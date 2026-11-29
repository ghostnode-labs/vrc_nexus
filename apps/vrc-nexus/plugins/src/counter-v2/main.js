'use strict';
/* Plugins 2.0 example: counter with a settings page and a sandboxed panel. Own example code (GhostNode Labs). */
module.exports = nexus => {
    let count = 0, cfg = {};
    const push = () => nexus.panel.send({ count, prefix: cfg.prefix, mode: cfg.mode, color: cfg.color });
    nexus.on('start', async () => {
        cfg = await nexus.settings.all();
        count = await nexus.storage.get('count', 0);
        push();
    });
    nexus.on('settings', values => { cfg = values; push(); });
    nexus.on('panel', async msg => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.op === 'hello') return push();
        if (msg.op === 'add') count += Number(cfg.step) || 1;
        if (msg.op === 'reset') count = 0;
        await nexus.storage.set('count', count);
        push();
        const words = cfg.words || [];
        if (cfg.announce && nexus.plugin.permissions.includes('chatbox')) {
            const w = words.length && count % 10 === 0 ? ' – ' + words[(count / 10) % words.length] : '';
            nexus.chatbox.send(cfg.prefix + ' ' + count + w).catch(e => nexus.log('Chatbox: ' + e.message));
        }
    });
};
