<ul class="sidebarItemList">
	{foreach from=$vrcCalendarItems item=vrcEvent}
		<li>
			<div class="sidebarItemTitle">
				<h3>{$vrcEvent->title}</h3>
				<small>{if $vrcEvent->allDay}{$vrcEvent->start|date}, {lang}wcf.vrcnexus.calendar.allDay{/lang}{else}{$vrcEvent->start|plainTime}{/if}{if $vrcEvent->location} · {$vrcEvent->location}{/if}</small>
			</div>
		</li>
	{/foreach}
</ul>
<p><a href="{$vrcCalendarUrl}" rel="nofollow noopener">{lang}wcf.vrcnexus.calendar.all{/lang}</a></p>
