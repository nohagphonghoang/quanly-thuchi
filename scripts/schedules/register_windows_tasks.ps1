<#
.SYNOPSIS
    Đăng ký các tác vụ định kỳ FinGuard trên Windows Task Scheduler:
      1. FinGuard_Daily_MySQL_Backup (02:00 hằng ngày)
      2. FinGuard_Daily_Recurring_Job (00:15 hằng ngày)
.EXAMPLE
    .\scripts\schedules\register_windows_tasks.ps1 -DryRun
    .\scripts\schedules\register_windows_tasks.ps1 -RetentionDays 14 -MinKeep 5
#>
param(
    [string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path,
    [string]$PhpPath = (Get-Command php -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
    [int]$RetentionDays = 14,
    [int]$MinKeep = 5,
    [switch]$DryRun
)

if (-not $PhpPath) {
    Write-Error "Không tìm thấy php.exe trong PATH. Truyền -PhpPath 'C:\path\to\php.exe'."
    exit 1
}

$backupScript = Join-Path $ProjectRoot "scripts\backup_db.php"
$recurringScript = Join-Path $ProjectRoot "scripts\run_recurring.php"

$tasks = @(
    @{
        Name = "FinGuard_Daily_MySQL_Backup"
        Time = "02:00"
        Args = "`"$backupScript`" --retention-days=$RetentionDays --min-keep=$MinKeep"
        Description = "Sao lưu MySQL FinGuard hàng ngày (nén gzip, SHA-256, verify và retention)"
    },
    @{
        Name = "FinGuard_Daily_Recurring_Job"
        Time = "00:15"
        Args = "`"$recurringScript`""
        Description = "Ghi nhận tự động các khoản chi định kỳ đến hạn cho FinGuard"
    }
)

foreach ($t in $tasks) {
    if ($DryRun) {
        Write-Host "[DRY-RUN] Task '$($t.Name)' lúc $($t.Time) hằng ngày:"
        Write-Host "          $PhpPath $($t.Args)"
        Write-Host "          WorkingDirectory: $ProjectRoot"
        continue
    }

    $action = New-ScheduledTaskAction -Execute $PhpPath -Argument $t.Args -WorkingDirectory $ProjectRoot
    $trigger = New-ScheduledTaskTrigger -Daily -At $t.Time
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $t.Name -Action $action -Trigger $trigger -Settings $settings -Description $t.Description -Force | Out-Null
    Write-Host "[OK] Đã đăng ký task '$($t.Name)' lúc $($t.Time) hằng ngày."
}
