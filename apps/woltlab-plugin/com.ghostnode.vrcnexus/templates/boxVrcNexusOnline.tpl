<ul class="sidebarItemList">
	{foreach from=$vrcOnlineUsers item=vrcUser}
		<li class="box32">
			{user object=$vrcUser type='avatar32' ariaHidden='true' tabindex='-1'}
			<div class="sidebarItemTitle">
				<h3>{user object=$vrcUser}</h3>
				<small>{lang}wcf.vrcnexus.online.now{/lang}</small>
			</div>
		</li>
	{/foreach}
</ul>
