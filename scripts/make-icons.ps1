Add-Type -AssemblyName System.Drawing
$dir = Join-Path $PSScriptRoot '..\assets'
New-Item -ItemType Directory -Force $dir | Out-Null
foreach ($size in @(16,48,128)) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $bg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(18,22,33))
  $g.FillRectangle($bg, 0, 0, $size, $size)
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(96,165,250), [Math]::Max(1.5, $size*0.055))
  $m = [Math]::Round($size*0.22)
  $len = [Math]::Round($size*0.22)
  $g.DrawLine($pen, $m, $m+$len, $m, $m)
  $g.DrawLine($pen, $m, $m, $m+$len, $m)
  $g.DrawLine($pen, $size-$m-$len, $m, $size-$m, $m)
  $g.DrawLine($pen, $size-$m, $m, $size-$m, $m+$len)
  $g.DrawLine($pen, $m, $size-$m-$len, $m, $size-$m)
  $g.DrawLine($pen, $m, $size-$m, $m+$len, $size-$m)
  $g.DrawLine($pen, $size-$m-$len, $size-$m, $size-$m, $size-$m)
  $g.DrawLine($pen, $size-$m, $size-$m-$len, $size-$m, $size-$m)
  $fg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $s = [Math]::Round($size*0.20)
  $g.FillRectangle($fg, [Math]::Round(($size-$s)/2), [Math]::Round(($size-$s)/2), $s, $s)
  $g.Dispose(); $pen.Dispose(); $bg.Dispose(); $fg.Dispose()
  $bmp.Save((Join-Path $dir "icon$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
Get-ChildItem $dir | Select-Object Name,Length
