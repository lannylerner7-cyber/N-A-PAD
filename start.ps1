param([string]$Address)
$ErrorActionPreference='Stop'
$here=$PSScriptRoot
$keys=[IO.Path]::GetFullPath((Join-Path $here '../../Temp/NA-Pad'))
[IO.Directory]::CreateDirectory($keys)|Out-Null
if(!$Address){$Address=(& node -e "const a=Object.entries(require('os').networkInterfaces()).flatMap(([name,v])=>v.map(x=>({...x,name}))).filter(x=>x.family==='IPv4'&&!x.internal);console.log((a.find(x=>/wi-?fi|wireless/i.test(x.name))||a[0]).address)").Trim()}
$certpath=Join-Path $keys 'lan.pfx'
try { if(!(Test-Path "$keys/cert-v2.flag") -or !(Test-Path $certpath) -or !(Test-Path "$keys/address.txt") -or (Get-Content "$keys/address.txt" -Raw).Trim() -ne $Address){
 $rsa=[Security.Cryptography.RSA]::Create(2048);$leafKey=[Security.Cryptography.RSA]::Create(2048)
 $sha=[Security.Cryptography.HashAlgorithmName]::SHA256;$pkcs=[Security.Cryptography.RSASignaturePadding]::Pkcs1
 $root=[Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=N.A. Pad local Wi-Fi CA',$rsa,$sha,$pkcs)
 $root.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true,$true,0,$true))
 $root.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new([Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyCertSign,$true))
 $ski=[Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($root.PublicKey,$false)
 $root.CertificateExtensions.Add($ski)
 $now=[DateTimeOffset]::UtcNow;$ca=$root.CreateSelfSigned($now.AddDays(-1),$now.AddYears(3))
 $leaf=[Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=N.A. Pad',$leafKey,$sha,$pkcs)
 $san=[Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new();$san.AddIpAddress([Net.IPAddress]::Parse($Address));$leaf.CertificateExtensions.Add($san.Build())
 $eku=[Security.Cryptography.OidCollection]::new();[void]$eku.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
 $leaf.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($eku,$false))
 $leaf.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
 $leaf.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509SubjectKeyIdentifierExtension]::new($leaf.PublicKey,$false))
 $hashBytes=for($i=0;$i -lt $ski.SubjectKeyIdentifier.Length;$i+=2){[Convert]::ToByte($ski.SubjectKeyIdentifier.Substring($i,2),16)}
 [byte[]]$aki=@(0x30,0x16,0x80,0x14)+$hashBytes
 $leaf.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509Extension]::new('2.5.29.35',$aki,$false))
 $serial=[Guid]::NewGuid().ToByteArray();$issued=$leaf.Create($ca,$now.AddHours(-1),$now.AddDays(365),$serial)
 $cert=[Security.Cryptography.X509Certificates.RSACertificateExtensions]::CopyWithPrivateKey($issued,$leafKey)
 [IO.File]::WriteAllBytes($certpath,$cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx,''))
 [IO.File]::WriteAllBytes("$keys/NA-Pad-CA.cer",$ca.RawData)
 [IO.File]::WriteAllText("$keys/address.txt",$Address)
 [IO.File]::WriteAllText("$keys/cert-v2.flag","2");$rsa.Dispose();$leafKey.Dispose()
}
} catch { Write-Warning "Local HTTPS certificate setup unavailable. The Wi-Fi HTTP controller can still run." }
$env:NA_PAD_IP=$Address
$existing=$false
try {
  $client=New-Object Net.WebClient
  $client.Proxy=$null
  $status=ConvertFrom-Json ($client.DownloadString("http://127.0.0.1:8787/health"))
  $existing=$status.secureUrl -eq "https://$Address`:8788/"
} catch {} finally { if($client){$client.Dispose()} }
if(!$existing){
 $proc=Start-Process -FilePath (Get-Command node).Source -ArgumentList 'host.mjs' -WorkingDirectory $here -WindowStyle Hidden -PassThru -RedirectStandardOutput "$keys/host.log" -RedirectStandardError "$keys/host.err"
 $proc.Id | Set-Content "$keys/host.pid"
}
Write-Output "Wi-Fi controller: http://$Address`:8787/   HTTPS: https://$Address`:8788/"
