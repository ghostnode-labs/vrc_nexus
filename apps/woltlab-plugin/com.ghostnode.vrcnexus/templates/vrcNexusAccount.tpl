{include file='userMenuSidebar'}

{include file='header' __disableAds=true __sidebarLeftHasMenu=true}

{if $vrcJustLinked}<p class="success" role="status">{lang}wcf.vrcnexus.link.success{/lang}</p>{/if}
{if $vrcJustUnlinked}<p class="success" role="status">{lang}wcf.vrcnexus.link.removed{/lang}</p>{/if}

<section class="section">
	<header class="sectionHeader">
		<h2 class="sectionTitle">{lang}wcf.vrcnexus.link.title{/lang}</h2>
		<p class="sectionDescription">{lang}wcf.vrcnexus.link.description{/lang}</p>
	</header>

	{if !$vrcConfigured}
		<p class="info" role="status">{lang}wcf.vrcnexus.link.notConfigured{/lang}</p>
	{elseif $vrcLink}
		{if !$vrcLink[isValid]}<p class="warning" role="status">{lang}wcf.vrcnexus.link.expired{/lang}</p>{/if}
		<dl>
			<dt>{lang}wcf.vrcnexus.link.account{/lang}</dt>
			<dd>{$vrcLink[siteName]}{if $vrcLink[profileURL]} · <a href="{$vrcLink[profileURL]}" class="externalURL" target="_blank" rel="noopener noreferrer">{lang}wcf.vrcnexus.link.profile{/lang}</a>{/if}</dd>
			<dt>{lang}wcf.vrcnexus.link.shared{/lang}</dt>
			<dd>
				{if $vrcLink[onlineState] == -1}{lang}wcf.vrcnexus.link.shared.noOnline{/lang}{else}{lang}wcf.vrcnexus.link.shared.online{/lang}{/if}{if $vrcLink[vrchatName]} · {lang}wcf.vrcnexus.link.shared.vrchatName{/lang}: {$vrcLink[vrchatName]}{/if}{if $vrcLink[vrchatURL]} · <a href="{$vrcLink[vrchatURL]}" class="externalURL" target="_blank" rel="nofollow noopener noreferrer">{lang}wcf.vrcnexus.profile.open{/lang}</a>{/if}
				<small>{lang}wcf.vrcnexus.link.shared.description{/lang}</small>
			</dd>
			<dt>{lang}wcf.vrcnexus.link.since{/lang}</dt>
			<dd>{@$vrcLink[linkTime]|time}</dd>
		</dl>
		<div class="formSubmit">
			{if !$vrcLink[isValid]}<a href="{link controller='VrcNexusLink'}{/link}" class="button buttonPrimary">{lang}wcf.vrcnexus.link.again{/lang}</a>{/if}
			<a href="{$vrcSiteUrl}/me.php?tab=profile" class="button" target="_blank" rel="noopener noreferrer">{lang}wcf.vrcnexus.link.settings{/lang}</a>
		</div>
		<form method="post" action="{link controller='VrcNexusUnlink'}{/link}">
			<div class="formSubmit">
				<button type="submit" class="button">{lang}wcf.vrcnexus.link.remove{/lang}</button>
				{csrfToken}
			</div>
		</form>
	{else}
		<p>{lang}wcf.vrcnexus.link.none{/lang}</p>
		<div class="formSubmit">
			<a href="{link controller='VrcNexusLink'}{/link}" class="button buttonPrimary">{lang}wcf.vrcnexus.link.start{/lang}</a>
		</div>
	{/if}
</section>

{include file='footer' __disableAds=true}
