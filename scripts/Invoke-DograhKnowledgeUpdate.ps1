[CmdletBinding()]
param(
    [switch]$DraftOnly,
    [switch]$PublishOnly
)

if ($DraftOnly -and $PublishOnly) {
    throw "Choose either -DraftOnly or -PublishOnly, not both."
}

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$adminScript = Join-Path $repoRoot "scripts\configure-dograh-agent.mjs"
$keyPath = Join-Path $env:LOCALAPPDATA "Nexora\Dograh\dograh-api-key.dpapi"

function Set-DograhKeyFileAcl {
    param([Parameter(Mandatory)][string]$Path)

    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $acl = New-Object System.Security.AccessControl.FileSecurity
    $acl.SetAccessRuleProtection($true, $false)
    $acl.SetOwner($identity.User)
    $rule = New-Object System.Security.AccessControl.FileSystemAccessRule(
        $identity.User,
        [System.Security.AccessControl.FileSystemRights]::FullControl,
        [System.Security.AccessControl.AccessControlType]::Allow
    )
    [void]$acl.AddAccessRule($rule)
    Set-Acl -LiteralPath $Path -AclObject $acl
}

function Save-DograhKeyOnce {
    param([Parameter(Mandatory)][securestring]$SecureKey)

    $directory = Split-Path -Parent $keyPath
    New-Item -ItemType Directory -Path $directory -Force | Out-Null

    # ConvertFrom-SecureString uses Windows DPAPI when no explicit AES key is supplied.
    $protected = ConvertFrom-SecureString -SecureString $SecureKey
    [System.IO.File]::WriteAllText($keyPath, $protected, [System.Text.Encoding]::UTF8)
    Set-DograhKeyFileAcl -Path $keyPath
}

function Get-DograhSecureKey {
    if (-not [string]::IsNullOrWhiteSpace($env:DOGRAH_API_TOKEN)) {
        if ($env:DOGRAH_API_TOKEN -notmatch '^dgr_.+') {
            throw "DOGRAH_API_TOKEN is not in the expected format. The value was not displayed."
        }

        $secure = ConvertTo-SecureString -String $env:DOGRAH_API_TOKEN -AsPlainText -Force
        if (-not (Test-Path -LiteralPath $keyPath -PathType Leaf)) {
            Save-DograhKeyOnce -SecureKey $secure
            Write-Host "Dograh key saved once in this Windows account's DPAPI-protected local store."
        }
        return $secure
    }

    if (Test-Path -LiteralPath $keyPath -PathType Leaf) {
        try {
            $protected = Get-Content -LiteralPath $keyPath -Raw
            return ConvertTo-SecureString -String $protected
        } catch {
            throw "The saved Dograh key cannot be decrypted under this Windows account. Re-save it from the original Windows account; the key was not displayed."
        }
    }

    Write-Host "First run only: enter the existing Dograh API key. It will be encrypted for this Windows account."
    $secure = Read-Host "Dograh API key (dgr_...)" -AsSecureString
    $pointer = [IntPtr]::Zero
    try {
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
        if ($plain -notmatch '^dgr_.+') {
            throw "The entered value is not in the expected Dograh API-key format. The value was not displayed."
        }
        Save-DograhKeyOnce -SecureKey $secure
        Write-Host "Dograh key saved once in this Windows account's DPAPI-protected local store."
        return $secure
    } finally {
        if ($pointer -ne [IntPtr]::Zero) {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        }
    }
}

if (-not (Test-Path -LiteralPath $adminScript -PathType Leaf)) {
    throw "Dograh admin script not found in this StudioFlow checkout."
}
if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
    throw "LOCALAPPDATA is unavailable; refusing to store a key outside the current Windows profile."
}

$secureKey = $null
$keyPointer = [IntPtr]::Zero
Push-Location $repoRoot
try {
    $secureKey = Get-DograhSecureKey
    $keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
    $env:DOGRAH_API_TOKEN = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
    $env:DOGRAH_API_URL = "https://api.dograh.com"

    & node $adminScript --preflight
    if ($LASTEXITCODE -ne 0) { throw "Dograh preflight failed; no knowledge update was attempted." }

    if (-not $PublishOnly) {
        & node $adminScript --configure --apply
        if ($LASTEXITCODE -ne 0) { throw "Knowledge upload/processing failed; the workflow was not published." }
        Write-Host "PASS: complete website knowledge sync verified and workflow draft saved for workflow 16972."
    }

    if (-not $DraftOnly) {
        & node $adminScript --publish --apply
        if ($LASTEXITCODE -ne 0) { throw "Dograh workflow publication failed." }
        Write-Host "PASS: workflow 16972 published with the verified draft."
    } else {
        Write-Host "NOTICE: draft-only mode; no workflow version was published."
    }

    Write-Host "The existing voice provider, Gemini model, voice settings and website embed settings were left unchanged."
    Write-Host "Future runs reuse the DPAPI-protected key; no new API key is required."
} finally {
    if ($keyPointer -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
    }
    if ($secureKey) { $secureKey.Dispose() }
    Remove-Item Env:DOGRAH_API_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:DOGRAH_API_URL -ErrorAction SilentlyContinue
    Pop-Location
}
