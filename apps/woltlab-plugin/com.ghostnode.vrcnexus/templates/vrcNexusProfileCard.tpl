<div class="vrcNexusProfileCard" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;max-width:560px;margin:2px 0;padding:8px 12px;border:1px solid var(--wcfContentBorderInner);border-radius:8px;background:var(--wcfContentBackground)">
	<span aria-hidden="true" style="font-size:24px;line-height:1">🥽</span>
	<div style="min-width:0;flex:1 1 180px">
		<div style="font-weight:600">VRChat{if $vrcName} · {$vrcName}{/if}{if $vrcOnline} <span style="font-size:12px;font-weight:400;color:#2e7d32;white-space:nowrap"><span aria-hidden="true">●</span> {lang}wcf.vrcnexus.online.now{/lang}</span>{/if}</div>
		<div style="font-size:12px;color:var(--wcfContentDimmedText)" title="{$vrcID}">{$vrcShortID}</div>
	</div>
	<a href="{$vrcURL}" class="button small externalURL" target="_blank" rel="nofollow ugc noopener" style="min-height:28px">{lang}wcf.vrcnexus.profile.open.card{/lang} ↗</a>
</div>
