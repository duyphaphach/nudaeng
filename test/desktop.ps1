# Starts the app on a real Windows desktop, plays with him by moving the real pointer, and checks what happens. The pictures go to screens/.
param([string]$App, [string]$Id)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Win {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(System.Drawing.Point p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
'@ -ReferencedAssemblies System.Drawing, System.Drawing.Primitives, System.Runtime.InteropServices, System.Runtime
[void][Win]::SetProcessDPIAware()
New-Item -ItemType Directory -Force screens | Out-Null
$screen = [System.Windows.Forms.Screen]::PrimaryScreen; $work = $screen.WorkingArea
$failed = 0
function Check($what, $ok) { if ($ok) { "ok      $what" } else { "FAILED  $what"; $script:failed++ } }

# A plain green window covers the desktop, so he is easy to find on a picture and clicks beside him have a place to go.
$log = Join-Path $env:TEMP 'behind.txt'; Remove-Item $log -ErrorAction Ignore
$behind = @"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
`$f = New-Object System.Windows.Forms.Form; `$f.BackColor = 'Lime'; `$f.FormBorderStyle = 'None'; `$f.WindowState = 'Maximized'
`$f.Add_MouseDown({ Add-Content '$log' 'click' }); [System.Windows.Forms.Application]::Run(`$f)
"@
$green = Start-Process pwsh -PassThru -ArgumentList '-NoProfile', '-WindowStyle', 'Hidden', '-EncodedCommand', ([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($behind)))
Start-Sleep 4

# A session of this very process, so that he has something to follow.
$claude = Join-Path $env:USERPROFILE '.claude'; New-Item -ItemType Directory -Force "$claude/sessions", "$claude/projects/demo" | Out-Null
function Session($status, $for) { @{ pid = $PID; sessionId = 'demo'; cwd = 'C:\work\demo-shop'; status = $status; waitingFor = $for; promptedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() } | ConvertTo-Json | Set-Content "$claude/sessions/$PID.json" }

function Shot($name) {
  $b = New-Object System.Drawing.Bitmap $screen.Bounds.Width, $screen.Bounds.Height
  $g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($screen.Bounds.Location, [System.Drawing.Point]::Empty, $screen.Bounds.Size); $g.Dispose(); $b.Save("$PWD/screens/$name.png"); $b
}
# Where he is on the screen: everything that is not the green behind him. It works for every model, but his speech bubble counts too, see Find-Quiet.
function Find($name) {
  $b = Shot $name; $xs = @(); $ys = @(); $white = 0
  for ($y = 0; $y -lt $work.Bottom; $y += 3) { for ($x = 0; $x -lt $work.Right; $x += 3) { $c = $b.GetPixel($x, $y); if ($c.R -gt 60 -or $c.B -gt 60 -or $c.G -lt 180) { $xs += $x; $ys += $y; if ($c.R -gt 250 -and $c.G -gt 250 -and $c.B -gt 250) { $white++ } } } }
  $b.Dispose(); if ($xs.Count -lt 40) { return $null }
  $m = $xs | Measure-Object -Minimum -Maximum -Average; $n = $ys | Measure-Object -Minimum -Maximum -Average
  [pscustomobject]@{ Left = $m.Minimum; Right = $m.Maximum; X = [int]$m.Average; Top = $n.Minimum; Bottom = $n.Maximum; Y = [int]$n.Average; Count = $xs.Count; White = $white }
}
# His buttons have a color that he does not have.
function Cookies($name) {
  $b = Shot $name; $xs = @(); $ys = @()
  for ($y = 0; $y -lt $work.Bottom; $y += 3) { for ($x = 0; $x -lt $work.Right; $x += 3) { $c = $b.GetPixel($x, $y); if ($c.R -gt 251 -and [Math]::Abs($c.G - 226) -lt 4 -and [Math]::Abs($c.B - 174) -lt 4) { $xs += $x; $ys += $y } } }
  $b.Dispose(); if ($xs.Count -lt 60) { return $null }
  $m = $xs | Measure-Object -Average; $n = $ys | Measure-Object -Minimum -Maximum
  [pscustomobject]@{ X = [int]$m.Average; Top = $n.Minimum; Bottom = $n.Maximum }
}
# He tells a joke now and then. This looks again until there is no bubble, the large white thing beside him, also none that just fades.
function Find-Quiet($name) { for ($i = 0; $i -lt 20; $i++) { $a = Find $name; if ($a -and $a.White -lt 80) { Start-Sleep -Milliseconds 500; $a = Find $name; if ($a -and $a.White -lt 80) { break } }; Start-Sleep 1 }; $a }
# The card is the only large white thing on the screen.
function Card($name) {
  $b = Shot $name; $xs = @(); $ys = @()
  for ($y = 0; $y -lt $work.Bottom; $y += 3) { for ($x = 0; $x -lt $work.Right; $x += 3) { $c = $b.GetPixel($x, $y); if ($c.R -gt 250 -and $c.G -gt 250 -and $c.B -gt 250) { $xs += $x; $ys += $y } } }
  $b.Dispose(); if ($xs.Count -lt 2000) { return $null }
  $m = $xs | Measure-Object -Minimum -Maximum; $n = $ys | Measure-Object -Minimum -Maximum
  [pscustomobject]@{ Left = $m.Minimum; Right = $m.Maximum; Top = $n.Minimum; Bottom = $n.Maximum }
}
# Asks the way Claude Code does: a copy of the app gets the question on its input, and its output is the answer.
function Ask {
  $how = [Diagnostics.ProcessStartInfo]::new($App, '--ask'); $how.RedirectStandardInput = $how.RedirectStandardOutput = $true; $how.UseShellExecute = $false
  $copy = [Diagnostics.Process]::Start($how)
  $copy.StandardInput.Write('{"session_id":"demo","cwd":"C:\\work\\demo-shop","hook_event_name":"PermissionRequest","tool_name":"AskUserQuestion","tool_input":{"questions":[{"question":"Tea or coffee?","header":"Drink","multiSelect":false,"options":[{"label":"Tea","description":""},{"label":"Coffee","description":""}]}]}}'); $copy.StandardInput.Close(); $copy
}
function Answer($copy) { if (-not $copy.WaitForExit(5000)) { $copy.Kill(); return 'no answer' }; $text = $copy.StandardOutput.ReadToEnd(); if ($text) { ($text | ConvertFrom-Json).hookSpecificOutput.decision.updatedInput.answers.'Tea or coffee?' } else { 'nothing' } }
# How long he needs depends on the machine, so this looks until the card is there. The first picture can show it while it still unfolds, so a second one tells where it is.
function Wait-Card($name) { for ($i = 0; $i -lt 12; $i++) { Start-Sleep 2; $e = Card $name; if ($e) { Start-Sleep 1; return Card $name } } }
# Somebody who works without a pause: the pointer never rests.
function Work($seconds) { for ($i = 0; $i -lt $seconds * 10; $i++) { [Win]::mouse_event(1, $(if ($i % 2) { 4294967293 } else { 3 }), 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 100 } }
function Click($x, $y) { Point $x $y; Start-Sleep -Milliseconds 400; Down; Up }

function Owner($x, $y) { $id = 0; [void][Win]::GetWindowThreadProcessId([Win]::GetAncestor([Win]::WindowFromPoint([System.Drawing.Point]::new($x, $y)), 2), [ref]$id); $id }
function Point($x, $y) { [void][Win]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 25 }
function Down { [Win]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80 }
function Up { [Win]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80 }
function Drag($x1, $y1, $x2, $y2) { Point $x1 $y1; Start-Sleep -Milliseconds 400; Down; for ($i = 1; $i -le 24; $i++) { Point ([int]($x1 + ($x2 - $x1) * $i / 24)) ([int]($y1 + ($y2 - $y1) * $i / 24)) }; Start-Sleep -Milliseconds 400; Up; Start-Sleep 4 }

Point 300 300
$pet = Start-Process $App -PassThru; $clock = [Diagnostics.Stopwatch]::StartNew()
try {
  $front = [Win]::GetForegroundWindow()
  # The first start of the web view can take long on a slow machine.
  do { Start-Sleep 1; $a = Find '1-start' } until ($a -or $clock.Elapsed.TotalSeconds -gt 40)
  'he shows up {0:n0} seconds after the start' -f $clock.Elapsed.TotalSeconds; Start-Sleep 7; $a = Find-Quiet '1-start'
  Check 'he is on the right edge' ($a -and $a.Right -ge $work.Right - 8)
  Check 'the window behind gets clicks beside him' ((Owner 300 300) -eq $green.Id)
  Point 300 300; Down; Up; Start-Sleep 1; Check 'a click beside him arrives behind' ((Test-Path $log) -and (Get-Content $log).Count -ge 1)
  $clicks = @(Get-Content $log -ErrorAction Ignore).Count

  Drag $a.X $a.Y ([int]($work.Width / 2)) ([int]($work.Height / 2))
  Check 'grabbing him does not click the window behind' (@(Get-Content $log -ErrorAction Ignore).Count -eq $clicks)
  Point 300 300; Start-Sleep 1
  $b = Find-Quiet '2-dropped'; Check 'he drops to the floor in the middle' ($b -and [Math]::Abs($b.X - $work.Width / 2) -lt 120 -and $b.Bottom -ge $work.Bottom - 14)
  Drag $b.X $b.Y 3 ([int]($work.Height / 2)); Point 600 300; Start-Sleep 1
  $c = Find-Quiet '3-left'; Check 'he holds the left edge' ($c -and $c.Left -le 6)
  Drag ($c.Left + 14) $c.Y ([int]($work.Width / 2)) 4; Point 200 600; Start-Sleep 1
  $d = Find-Quiet '4-top'; Check 'he hangs from the top edge' ($d -and $d.Top -le 12)
  Session 'busy' ''; Start-Sleep 3; [void](Shot '5-busy')
  Session 'waiting' 'permission prompt'; Start-Sleep 4; [void](Shot '6-needs-you')
  Point 400 300; $copy = Ask; $e = Wait-Card '7-question'
  Check 'he brings the question beside the pointer' ($e -and $e.Left -gt 400 -and $e.Left -lt 480)
  if ($e) { Click ($e.Left + 150) ($e.Top + 86) }; $said = Answer $copy; Check "a click on Tea answers Claude: $said" ($said -eq 'Tea')
  Check 'the window behind did not get that click' (@(Get-Content $log -ErrorAction Ignore).Count -eq $clicks)
  Start-Sleep 5; Click 400 300; $front = [Win]::GetForegroundWindow(); $owner = 0; [void][Win]::GetWindowThreadProcessId($front, [ref]$owner); Check 'the window behind is in front' ($owner -eq $green.Id)
  $copy = Ask; $e = Wait-Card '8-own-answer'
  if ($e) { Click ($e.Left + 100) ($e.Bottom - 81); Start-Sleep 1; [System.Windows.Forms.SendKeys]::SendWait('Green tea'); Start-Sleep 1; [void](Shot '9-typed'); [System.Windows.Forms.SendKeys]::SendWait('{ENTER}') }
  $said = Answer $copy; Check "an answer of your own arrives: $said" ($said -eq 'Green tea')
  Start-Sleep 1; Check 'the window you worked in has the keyboard again' ([Win]::GetForegroundWindow() -eq $front)
  Start-Sleep 5; Point 400 300; $copy = Ask; Work 20; $e = Card '10-elsewhere'; Check 'he comes although you never pause' $e; Session 'busy' ''; $said = Answer $copy; Start-Sleep 1
  Check "he takes the card away when you answer in Claude Code: $said" ($e -and $said -eq 'nothing' -and -not (Card '11-gone'))
  Session 'waiting' 'permission prompt'; Start-Sleep 6; $d = Find '12-back'
  Point $d.X $d.Y; Start-Sleep -Milliseconds 500; [Win]::mouse_event(8, 0, 0, 0, [UIntPtr]::Zero); [Win]::mouse_event(16, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep 2; [void](Shot '13-menu')
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}{ESC}'); Start-Sleep 1
  # This session runs in no VS Code, so there are two buttons: a new chat, and hide.
  Session 'idle' ''; Point 300 300; Start-Sleep 9; $g = Find-Quiet '14-rests'; Point $g.X $g.Y; Start-Sleep -Milliseconds 1500; $k = Cookies '15-buttons'; Check 'his buttons show beside him' ($k -and $k.Bottom - $k.Top -gt 45)
  if ($k) {
    Click $k.X ($k.Bottom - 6); Point 300 300; Start-Sleep 4; $h = Find-Quiet '16-hidden'; Check 'the last one hides him' ($h -and $h.Bottom -lt $g.Bottom - 30)
    if ($h) { Click $h.X $h.Y }; Point 300 300; Start-Sleep 4; $h = Find-Quiet '17-back'; Check 'a click brings him back' ($h -and $h.Bottom -gt $g.Bottom - 20)
  }
  Check 'he is still running' (-not $pet.HasExited)
  $all = Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq $pet.Id -or ($_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -match [regex]::Escape($Id)) }
  $t0 = ($all | ForEach-Object { (Get-Process -Id $_.ProcessId -ErrorAction Ignore).CPU } | Measure-Object -Sum).Sum; Start-Sleep 10
  $t1 = ($all | ForEach-Object { (Get-Process -Id $_.ProcessId -ErrorAction Ignore).CPU } | Measure-Object -Sum).Sum
  $memory = ($all | ForEach-Object { (Get-Process -Id $_.ProcessId -ErrorAction Ignore).PrivateMemorySize64 } | Measure-Object -Sum).Sum / 1MB
  'uses {0:n1}% of one core and {1:n0} MB in {2} processes, on a machine without a graphics card' -f (($t1 - $t0) * 10), $memory, @($all).Count
} finally { Stop-Process -Id $pet.Id, $green.Id -Force -ErrorAction Ignore; Remove-Item "$claude/sessions/$PID.json" -ErrorAction Ignore }
if ($failed) { exit 1 }
