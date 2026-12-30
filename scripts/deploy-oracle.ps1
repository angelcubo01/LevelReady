[CmdletBinding()]
param(
    [ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9.-]*$')]
    [string] $Server,

    [string] $IdentityFile,

    [string] $Revision = 'HEAD',

    [ValidatePattern('^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$')]
    [string] $Domain = 'levelready.angelpicado.com',

    [ValidatePattern('^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+$')]
    [string] $AdminEmail = 'admin@levelready.local'
)

$ErrorActionPreference = 'Stop'
if (-not $Server) { $Server = $Domain }
if (-not $IdentityFile) {
    $defaultKey = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.ssh\levelready-oci'
    if (Test-Path -LiteralPath $defaultKey -PathType Leaf) { $IdentityFile = $defaultKey }
}
$repo = Split-Path -Parent $PSScriptRoot
$commit = & git -C $repo rev-parse --verify --end-of-options "${Revision}^{commit}"
if ($LASTEXITCODE -ne 0 -or $commit -cnotmatch '^[a-f0-9]{40,64}$') {
    throw "Unknown Git revision: $Revision"
}
if (& git -C $repo status --porcelain) {
    Write-Host "Deploying committed revision $commit. Working tree changes stay on this computer."
}

$sshOptions = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'StrictHostKeyChecking=accept-new')
if ($IdentityFile) {
    $sshOptions += @('-o', 'IdentitiesOnly=yes', '-i', (Resolve-Path -LiteralPath $IdentityFile).Path)
}
$target = "ubuntu@$Server"
$archive = Join-Path ([System.IO.Path]::GetTempPath()) ('levelready-' + [guid]::NewGuid().ToString('N') + '.tar.gz')
$upload = $null

try {
    & git -C $repo archive --format=tar.gz "--output=$archive" $commit
    if ($LASTEXITCODE -ne 0) { throw 'Could not archive the selected revision.' }

    $upload = & ssh @sshOptions $target 'mktemp -d /tmp/levelready-upload.XXXXXXXXXX'
    if ($LASTEXITCODE -ne 0 -or $upload -cnotmatch '^/tmp/levelready-upload\.[A-Za-z0-9]{10}$') {
        throw 'SSH did not return a deployment directory. Check the server and its SSH key.'
    }

    & scp @sshOptions (Join-Path $PSScriptRoot 'deploy-oracle.sh') (Join-Path $PSScriptRoot 'oracle-public-origin.patch') "${target}:$upload/"
    if ($LASTEXITCODE -ne 0) { throw 'Could not upload the deployment scripts.' }
    & scp @sshOptions $archive "${target}:$upload/source.tar.gz"
    if ($LASTEXITCODE -ne 0) { throw 'Could not upload the source archive.' }

    & ssh @sshOptions $target "bash '$upload/deploy-oracle.sh' '$Domain' '$commit' '$AdminEmail'"
    if ($LASTEXITCODE -ne 0) { throw 'The server did not complete the deployment. See the output above.' }
} finally {
    if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive }
    if ($upload -cmatch '^/tmp/levelready-upload\.[A-Za-z0-9]{10}$') {
        & ssh @sshOptions $target "rm -rf -- '$upload'"
        if ($LASTEXITCODE -ne 0) { Write-Warning "Could not remove the temporary upload on $Server." }
    }
}

try {
    $status = Invoke-RestMethod -Uri "https://$Domain/api/status" -TimeoutSec 15
    if ($status.app -ne 'LevelReady') { throw 'Unexpected public response.' }
    Write-Host "Verified https://$Domain"
} catch {
    Write-Warning "LevelReady passed its local health check. HTTPS at $Domain is pending. Check DNS, OCI ingress and the Caddy logs."
}
