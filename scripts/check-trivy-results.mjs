import { readFileSync } from 'node:fs';

const reportPath = process.argv[2] ?? 'trivy-results.json';
let report;
try {
  report = JSON.parse(readFileSync(reportPath, 'utf8'));
} catch (error) {
  console.error(`::error title=Trivy report unavailable::${String(error).replaceAll('%', '%25').replaceAll('\n', '%0A').replaceAll('\r', '%0D')}`);
  process.exit(2);
}

const findings = (report.Results ?? []).flatMap((result) =>
  (result.Vulnerabilities ?? [])
    .filter((item) => item.Severity === 'CRITICAL')
    .map((item) => ({ target: result.Target ?? 'unknown target', ...item })),
);

function escapeCommandValue(value) {
  return String(value ?? 'unknown').replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A').replaceAll(':', '%3A').replaceAll(',', '%2C');
}

if (findings.length === 0) {
  console.log('Trivy CRITICAL vulnerability gate passed.');
  process.exit(0);
}

for (const item of findings) {
  const summary = `${item.VulnerabilityID ?? 'unknown ID'}: ${item.PkgName ?? 'unknown package'} ${item.InstalledVersion ?? ''} → ${item.FixedVersion ? `fixed in ${item.FixedVersion}` : 'no fixed version'} (${item.target})`;
  console.log(`::error title=Trivy CRITICAL finding::${escapeCommandValue(summary)}`);
}
console.error(`Trivy found ${findings.length} CRITICAL vulnerability finding(s).`);
process.exit(1);
