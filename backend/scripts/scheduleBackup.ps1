# Đặt lịch sao lưu CSDL mỗi ngày trên Windows (Task Scheduler). Chạy: npm run db:schedule
# Đổi giờ: npm run db:schedule -- -At 07:30      Gỡ lịch: npm run db:schedule -- -Remove
param([string]$At = '21:00', [switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'MedFai - Sao luu database'

if ($Remove) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    Write-Host 'Đã gỡ lịch sao lưu.'
    exit
}

$backend = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
$action = New-ScheduledTaskAction -Execute $node -Argument 'scripts/backupDb.js' -WorkingDirectory $backend
$trigger = New-ScheduledTaskTrigger -Daily -At $At
# Máy tắt đúng giờ thì chạy bù khi mở lại; laptop dùng pin vẫn chạy.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Host "Đã đặt lịch sao lưu mỗi ngày lúc $At."
