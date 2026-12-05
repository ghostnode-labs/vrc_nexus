<?php
// SPDX-License-Identifier: AGPL-3.0-only
// Tests for the Sylvan Club style package. Plain php, no dependencies:  php apps/woltlab-style/tests/style_test.php
// WCAG 2.x contrast formula (relative luminance) computed from the real values in variables.xml.

$root = dirname(__DIR__) . '/com.ghostnode.style.sylvanclub';
$fail = 0; $n = 0;
function ok(bool $c, string $m): void { global $fail, $n; $n++; if (!$c) { $fail++; echo "FAIL: $m\n"; } else { echo "ok   $m\n"; } }

function lum(string $hex): float {
    $hex = ltrim($hex, '#');
    $c = [hexdec(substr($hex, 0, 2)), hexdec(substr($hex, 2, 2)), hexdec(substr($hex, 4, 2))];
    foreach ($c as &$v) { $v /= 255; $v = $v <= 0.03928 ? $v / 12.92 : pow(($v + 0.055) / 1.055, 2.4); }
    return 0.2126 * $c[0] + 0.7152 * $c[1] + 0.0722 * $c[2];
}
function contrast(string $a, string $b): float {
    $l1 = lum($a); $l2 = lum($b); if ($l1 < $l2) { [$l1, $l2] = [$l2, $l1]; }
    return ($l1 + 0.05) / ($l2 + 0.05);
}

// well-formed XML
$xmlFiles = ['package.xml', 'templateListener.xml', 'style/style.xml', 'style/variables.xml', 'language/en.xml', 'language/de.xml'];
$docs = [];
foreach ($xmlFiles as $f) {
    libxml_use_internal_errors(true);
    $d = new DOMDocument();
    $good = $d->load("$root/$f");
    ok($good, "well-formed: $f");
    $docs[$f] = $d;
}

// package
$pkg = simplexml_load_file("$root/package.xml");
ok((string)$pkg['name'] === 'com.ghostnode.style.sylvanclub', 'package name');
ok((string)$pkg->packageinformation->version === '1.0.0', 'package version 1.0.0');
ok((string)$pkg->authorinformation->author === 'GhostNode Labs', 'author');
ok((string)$pkg->requiredpackages->requiredpackage['minversion'] === '6.0.0', 'requires WSC >= 6.0.0');
ok((string)$pkg->excludedpackages->excludedpackage['version'] === '7.0.0 Alpha 1', 'excludes 7.0.0 Alpha 1');
ok(count($pkg->instructions) === 2, 'install + update instructions');

// style.xml references
$st = simplexml_load_file("$root/style/style.xml");
foreach (['image', 'image2x'] as $k) ok(is_file("$root/style/" . $st->general->$k), "preview file $k exists");
$sz = getimagesize("$root/style/preview.png"); $sz2 = getimagesize("$root/style/preview@2x.png");
ok($sz && $sz2 && $sz2[0] === 2 * $sz[0] && $sz2[1] === 2 * $sz[1], 'preview@2x is double size');

// variables
$vars = [];
foreach (simplexml_load_file("$root/style/variables.xml")->variable as $v) $vars[(string)$v['name']] = (string)$v;
$pairs = [
    ['wcfContentText', 'wcfContentBackground', 'content text'],
    ['wcfContentDimmedText', 'wcfContentBackground', 'muted text'],
    ['wcfContentDimmedLink', 'wcfContentBackground', 'muted link'],
    ['wcfContentLink', 'wcfContentBackground', 'link'],
    ['wcfContentLinkActive', 'wcfContentBackground', 'link hover (violet)'],
    ['wcfContentHeadlineText', 'wcfContentBackground', 'headline'],
    ['wcfSidebarText', 'wcfSidebarBackground', 'sidebar text'],
    ['wcfSidebarLink', 'wcfSidebarBackground', 'sidebar link'],
    ['wcfSidebarLinkActive', 'wcfSidebarBackground', 'sidebar link hover'],
    ['wcfSidebarDimmedText', 'wcfSidebarBackground', 'sidebar muted'],
    ['wcfContentText', 'wcfContentContainerBackground', 'text on page background'],
    ['wcfContentLink', 'wcfContentContainerBackground', 'link on page background'],
    ['wcfContentDimmedText', 'wcfContentContainerBackground', 'muted on page background'],
    ['wcfContentDimmedLinkActive', 'wcfContentBackground', 'muted link hover'],
    ['wcfContentHeadlineLink', 'wcfContentBackground', 'headline link'],
    ['wcfContentHeadlineLinkActive', 'wcfContentBackground', 'headline link hover'],
    ['wcfInputLabel', 'wcfContentBackground', 'input label'],
    ['wcfInputTextActive', 'wcfInputBackgroundActive', 'input text focused'],
    ['wcfInputPlaceholderActive', 'wcfInputBackgroundActive', 'placeholder focused'],
    ['wcfHeaderSearchBoxPlaceholder', 'wcfHeaderSearchBoxBackground', 'search placeholder'],
    ['wcfHeaderSearchBoxTextActive', 'wcfHeaderSearchBoxBackgroundActive', 'search focused'],
    ['wcfHeaderSearchBoxPlaceholderActive', 'wcfHeaderSearchBoxBackgroundActive', 'search placeholder focused'],
    ['wcfHeaderMenuLink', 'wcfHeaderMenuLinkBackground', 'menu link'],
    ['wcfHeaderMenuDropdownLink', 'wcfHeaderMenuDropdownBackground', 'menu dropdown'],
    ['wcfHeaderMenuDropdownLinkActive', 'wcfHeaderMenuDropdownBackgroundActive', 'menu dropdown hover'],
    ['wcfNavigationText', 'wcfNavigationBackground', 'navigation (breadcrumb) text'],
    ['wcfNavigationLink', 'wcfNavigationBackground', 'navigation link'],
    ['wcfNavigationLinkActive', 'wcfNavigationBackground', 'navigation link hover'],
    ['wcfUserMenuText', 'wcfUserMenuBackground', 'user menu'],
    ['wcfUserMenuTextDimmed', 'wcfUserMenuBackground', 'user menu muted'],
    ['wcfUserMenuTextActive', 'wcfUserMenuBackgroundActive', 'user menu hover'],
    ['wcfTooltipText', 'wcfTooltipBackground', 'tooltip'],
    ['wcfEditorButtonText', 'wcfEditorButtonBackground', 'editor button'],
    ['wcfEditorButtonTextDisabled', 'wcfEditorButtonBackground', 'editor button disabled'],
    ['wcfEditorButtonTextActive', 'wcfEditorButtonBackgroundActive', 'editor button active'],
    ['wcfContentText', 'wcfTabularBoxBackgroundActive', 'tabular row hover'],
    ['wcfTabularBoxHeadlineActive', 'wcfTabularBoxBackgroundActive', 'tabular headline hover'],
    ['wcfTabularBoxHeadline', 'wcfContentBackground', 'tabular headline'],
    ['wcfSidebarDimmedLink', 'wcfSidebarBackground', 'sidebar muted link'],
    ['wcfSidebarDimmedLinkActive', 'wcfSidebarBackground', 'sidebar muted link hover'],
    ['wcfSidebarHeadlineText', 'wcfSidebarBackground', 'sidebar headline'],
    ['wcfSidebarHeadlineLink', 'wcfSidebarBackground', 'sidebar headline link'],
    ['wcfSidebarHeadlineLinkActive', 'wcfSidebarBackground', 'sidebar headline link hover'],
    ['wcfStatusInfoLink', 'wcfStatusInfoBackground', 'status info link'],
    ['wcfStatusInfoLinkActive', 'wcfStatusInfoBackground', 'status info link hover'],
    ['wcfStatusSuccessLink', 'wcfStatusSuccessBackground', 'status success link'],
    ['wcfStatusSuccessLinkActive', 'wcfStatusSuccessBackground', 'status success link hover'],
    ['wcfStatusWarningLink', 'wcfStatusWarningBackground', 'status warning link'],
    ['wcfStatusWarningLinkActive', 'wcfStatusWarningBackground', 'status warning link hover'],
    ['wcfStatusErrorLink', 'wcfStatusErrorBackground', 'status error link'],
    ['wcfStatusErrorLinkActive', 'wcfStatusErrorBackground', 'status error link hover'],
    ['wcfFooterBoxLinkActive', 'wcfFooterBoxBackground', 'footer box link hover'],
    ['wcfFooterBoxHeadlineText', 'wcfFooterBoxBackground', 'footer box headline'],
    ['wcfFooterBoxHeadlineLink', 'wcfFooterBoxBackground', 'footer box headline link'],
    ['wcfFooterBoxHeadlineLinkActive', 'wcfFooterBoxBackground', 'footer box headline link hover'],
    ['wcfFooterHeadlineText', 'wcfFooterBackground', 'footer headline'],
    ['wcfFooterHeadlineLink', 'wcfFooterBackground', 'footer headline link'],
    ['wcfFooterHeadlineLinkActive', 'wcfFooterBackground', 'footer headline link hover'],
    ['wcfFooterCopyrightLinkActive', 'wcfFooterCopyrightBackground', 'powered-by link hover'],
    ['wcfButtonText', 'wcfButtonBackground', 'button'],
    ['wcfButtonTextActive', 'wcfButtonBackgroundActive', 'button active'],
    ['wcfButtonPrimaryText', 'wcfButtonPrimaryBackground', 'primary button'],
    ['wcfButtonPrimaryTextActive', 'wcfButtonPrimaryBackgroundActive', 'primary button active'],
    ['wcfButtonDisabledText', 'wcfButtonDisabledBackground', 'disabled button'],
    ['wcfInputText', 'wcfInputBackground', 'input'],
    ['wcfInputText', 'wcfInputBackgroundActive', 'input focused'],
    ['wcfInputPlaceholder', 'wcfInputBackground', 'input placeholder'],
    ['wcfInputDisabledText', 'wcfInputDisabledBackground', 'input disabled'],
    ['wcfHeaderText', 'wcfHeaderBackground', 'header text'],
    ['wcfHeaderLink', 'wcfHeaderBackground', 'header link'],
    ['wcfHeaderLinkActive', 'wcfHeaderBackground', 'header link active'],
    ['wcfHeaderSearchBoxText', 'wcfHeaderSearchBoxBackground', 'search box'],
    ['wcfHeaderMenuLink', 'wcfHeaderMenuBackground', 'main navigation'],
    ['wcfHeaderMenuLinkActive', 'wcfHeaderMenuBackground', 'main navigation active'],
    ['wcfHeaderMenuLinkActive', 'wcfHeaderMenuLinkBackgroundActive', 'main navigation active tab'],
    ['wcfDropdownText', 'wcfDropdownBackground', 'dropdown'],
    ['wcfDropdownLink', 'wcfDropdownBackground', 'dropdown link'],
    ['wcfDropdownLinkActive', 'wcfDropdownBackgroundActive', 'dropdown hover'],
    ['wcfFooterText', 'wcfFooterBackground', 'footer text'],
    ['wcfFooterLink', 'wcfFooterBackground', 'footer link'],
    ['wcfFooterLinkActive', 'wcfFooterBackground', 'footer link hover'],
    ['wcfFooterBoxText', 'wcfFooterBoxBackground', 'footer box'],
    ['wcfFooterBoxLink', 'wcfFooterBoxBackground', 'footer box link'],
    ['wcfFooterCopyrightText', 'wcfFooterCopyrightBackground', 'copyright line'],
    ['wcfFooterCopyrightLink', 'wcfFooterCopyrightBackground', '"Powered by GhostNode" line (link)'],
    ['wcfStatusInfoText', 'wcfStatusInfoBackground', 'status info'],
    ['wcfStatusSuccessText', 'wcfStatusSuccessBackground', 'status success'],
    ['wcfStatusWarningText', 'wcfStatusWarningBackground', 'status warning'],
    ['wcfStatusErrorText', 'wcfStatusErrorBackground', 'status error'],
];
// variable names must exist in WoltLab 6.0 (list extracted from WoltLab's install.sql) and all colour variables must be set
$known = array_filter(array_map('trim', file(dirname(__DIR__) . '/wcf60-variable-names.txt')));
$special = ['individualScss', 'overrideScss', 'individualScssDarkMode'];
$unknown = array_diff(array_keys($vars), $known, $special);
ok(!$unknown, 'all variable names exist in WSC 6.0' . ($unknown ? ': ' . implode(', ', $unknown) : ''));
$unset = [];
foreach ($known as $k) if (preg_match('/Background|Text|Link|Border|Color|Indicator|Placeholder|Label|Shadow/', $k) && (!isset($vars[$k]) || $vars[$k] === '')) $unset[] = $k;
ok(!$unset, 'every colour variable is set (no light defaults show through)' . ($unset ? ': ' . implode(', ', $unset) : ''));
ok(!isset($vars['individualScssDarkMode']) && strpos(file_get_contents("$root/style/style.xml"), 'arkMode') === false, 'dark-only: no dark-mode switch declared');
foreach ($pairs as [$fg, $bg, $label]) {
    $ok = isset($vars[$fg], $vars[$bg]) && preg_match('/^#[0-9a-f]{6}$/i', $vars[$fg]) && preg_match('/^#[0-9a-f]{6}$/i', $vars[$bg]);
    if (!$ok) { ok(false, "$label: variables $fg / $bg missing or not #rrggbb"); continue; }
    $c = contrast($vars[$fg], $vars[$bg]);
    ok($c >= 4.5, sprintf('contrast %s %.2f:1 (%s on %s)', $label, $c, $vars[$fg], $vars[$bg]));
}
// "Powered by" inline SCSS colours (hard-coded in individualScss) on the copyright background
$scss = $vars['individualScss'] ?? '';
ok(contrast('#3ad8ff', $vars['wcfFooterCopyrightBackground']) >= 4.5 && contrast('#c4a0ff', $vars['wcfFooterCopyrightBackground']) >= 4.5, 'Powered-by SCSS link + hover colours readable');
ok(strpos($scss, 'prefers-reduced-motion') !== false && strpos($scss, 'prefers-reduced-transparency') !== false && strpos($scss, 'prefers-contrast: more') !== false, 'SCSS respects reduced motion / transparency / more contrast');
ok(strpos($scss, ':focus-visible') !== false, 'SCSS has visible focus');
ok(preg_match('/font-size:\s*([0-9.]+)rem/', $scss, $m) && (float)$m[1] >= 0.75, 'Powered-by font size >= 12px');
ok(strpos($scss, 'backdrop-filter') === false, 'no blur on non-floating layers');

// template listener
$tl = file_get_contents("$root/templateListener.xml");
ok(strpos($tl, 'https://ghostnode-labs.dev') !== false && strpos($tl, 'rel="noopener"') !== false, 'footer listener links ghostnode-labs.dev with rel=noopener');
ok(strpos($tl, '<templatename>pageFooterCopyright</templatename>') !== false && strpos($tl, '<eventname>copyright</eventname>') !== false, 'footer listener template/event');
ok(strpos(file_get_contents("$root/language/en.xml"), 'Powered by GhostNode') !== false, 'text "Powered by GhostNode"');

// no external URLs except ghostnode-labs.dev (+ schema/XSD namespace URLs of WoltLab), no font downloads
$allowed = ['https://ghostnode-labs.dev', 'http://www.woltlab.com', 'http://www.w3.org/2001/XMLSchema-instance'];
$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
$extBad = []; $fontBad = [];
foreach ($it as $f) {
    $p = $f->getPathname();
    if (preg_match('/\.(png|tar)$/', $p)) continue;
    $t = file_get_contents($p);
    if (preg_match_all('#https?://[^\s"\'<>)]+#', $t, $mm)) foreach ($mm[0] as $u) {
        $good = false; foreach ($allowed as $a) if (strpos($u, $a) === 0) $good = true;
        if (!$good) $extBad[] = "$p: $u";
    }
    if (preg_match('/@import|@font-face|fonts\.googleapis|\.woff|\.ttf|useGoogleFont">1/i', $t)) $fontBad[] = $p;
}
ok(!$extBad, 'no external URLs except ghostnode-labs.dev' . ($extBad ? ' ' . implode('; ', $extBad) : ''));
ok(!$fontBad, 'no font downloads / @font-face' . ($fontBad ? ' ' . implode('; ', $fontBad) : ''));
ok(($vars['useGoogleFont'] ?? '') === '0', 'useGoogleFont = 0 (system stacks)');
ok(strpos($tl . $scss, 'url(') === false, 'no url() in SCSS/listener');

echo $fail ? "\n$fail of $n FAILED\n" : "\nall $n passed\n";
exit($fail ? 1 : 0);
