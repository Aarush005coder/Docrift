param(
  [string]$BackupDir = "C:\DocuPolish\database\backups"
)

New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
$stamp = Get-Date -Format "yyyyMMdd_HHmmss"

if ($env:DATABASE_URL) {
  $out = Join-Path $BackupDir "docupolish_pg_$stamp.sql"
  pg_dump $env:DATABASE_URL | Out-File -Encoding utf8 $out
  Write-Output "Backed up PostgreSQL to $out"
} else {
  $src = "C:\DocuPolish\backend\db.sqlite3"
  if (-not (Test-Path $src)) {
    Write-Error "SQLite database not found at $src"
    exit 1
  }
  $dest = Join-Path $BackupDir "docupolish_sqlite_$stamp.sqlite3"
  Copy-Item $src $dest -Force
  Write-Output "Backed up SQLite database to $dest"
}
