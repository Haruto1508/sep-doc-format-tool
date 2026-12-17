# Build the same portable Windows archive locally and in GitHub Actions.
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath (Join-Path $PSScriptRoot '..')
try {
    $metadata = cargo metadata --format-version 1 --no-deps --locked
    if ($LASTEXITCODE) { throw 'Could not read Cargo metadata.' }
    $workspace = $metadata | ConvertFrom-Json
    $version = ($workspace.packages | Where-Object { $_.name -eq 'docformat' }).version
    if ($version -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$') {
        throw "Unsupported release version: $version"
    }

    cargo build --locked --release -p docformat
    if ($LASTEXITCODE) { throw 'DocFormat build failed.' }

    $binary = Join-Path $workspace.target_directory 'release/docformat.exe'
    $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($binary))
    try {
        $reader.BaseStream.Position = 0x3c
        $reader.BaseStream.Position = $reader.ReadInt32()
        if ($reader.ReadUInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne 0x8664) {
            throw 'Expected a Windows x64 executable.'
        }
    } finally {
        $reader.Dispose()
    }

    $dist = New-Item -ItemType Directory -Path 'dist' -Force
    $base = "DocFormat-Desktop-$version"
    $exe = Join-Path $dist.FullName "$base.exe"
    $archive = Join-Path $dist.FullName "$base-windows-x64.zip"
    Copy-Item -LiteralPath $binary -Destination $exe -Force
    Compress-Archive -LiteralPath $exe -DestinationPath $archive -CompressionLevel Optimal -Force
    $sha = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    "$sha  $base-windows-x64.zip" | Set-Content -LiteralPath "$archive.sha256" -Encoding ascii
    Write-Output "$archive  SHA256 $sha"
    if ($env:GITHUB_OUTPUT) { "version=$version" >> $env:GITHUB_OUTPUT }
} finally {
    Pop-Location
}
