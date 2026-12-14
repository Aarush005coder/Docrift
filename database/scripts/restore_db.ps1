param(
  [Parameter(Mandatory = $true)]
  [string]$BackupFile
)

if (-not (Test-Path $BackupFile)) {
  Write-Error "Backup file not found: $BackupFile"
  exit 1
}

if ($env:DATABASE_URL) {
  psql $env:DATABASE_URL -f $BackupFile
  Write-Output "Restored PostgreSQL from $BackupFile"
} else {
  Copy-Item $BackupFile "C:\DocuPolish\backend\db.sqlite3" -Force
  Write-Output "Restored SQLite database from $BackupFile"
}
