import { readFileSync } from 'node:fs';

const reportPath = process.argv[2] ?? 'trivy-results.json';
let report;
try {
  report = JSON.parse(readFileSync(reportPath, 'utf8'));
} catch (error) {
  console.error(`::error title=Trivy report unavailable::${String(error).replaceAll('%', '%25').replaceAll('\n', '%0A').replaceAll('\r', '%0D')}`);
  process.exit(2);
}

if (!Array.isArray(report.Results)) {
  console.error('::error title=Trivy report invalid::Expected a Results array in the Trivy JSON report.');
  process.exit(2);
}

const allVulnerabilities = report.Results.flatMap((result) => result.Vulnerabilities ?? []);
const allSecrets = report.Results.flatMap((result) => result.Secrets ?? []);
const findings = report.Results.flatMap((result) => {
  const target = result.Target ?? 'unknown target';
  const vulnerabilities = (result.Vulnerabilities ?? [])
    .filter((item) => item.Severity === 'CRITICAL')
    .map((item) => ({ kind: 'vulnerability', target, ...item }));
  const secrets = (result.Secrets ?? [])
    .filter((item) => item.Severity === 'CRITICAL')
    .map((item) => ({ kind: 'secret', target, ...item }));
  return [...vulnerabilities, ...secrets];
});

function escapeCommandValue(value) {
  return String(value ?? 'unknown').replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A').replaceAll(':', '%3A').replaceAll(',', '%2C');
}

console.log(
  `::notice title=Trivy multi-platform report::results=${report.Results.length}; vulnerabilities=${allVulnerabilities.length} (critical=${allVulnerabilities.filter((item) => item.Severity === 'CRITICAL').length}); secrets=${allSecrets.length} (critical=${allSecrets.filter((item) => item.Severity === 'CRITICAL').length})`,
);

if (findings.length === 0) {
  console.log('Trivy CRITICAL vulnerability gate passed.');
  process.exit(0);
}

for (const item of findings) {
  const summary = item.kind === 'secret'
    ? `Secret detected: ${item.Category ?? item.Title ?? 'unknown category'} [${item.RuleID ?? 'unknown rule'}]${item.StartLine ? ` at line ${item.StartLine}` : ''} (${item.target}); value redacted`
    : `${item.VulnerabilityID ?? 'unknown ID'}: ${item.PkgName ?? 'unknown package'} ${item.InstalledVersion ?? ''} → ${item.FixedVersion ? `fixed in ${item.FixedVersion}` : 'no fixed version'} (${item.target})`;
  const title = item.kind === 'secret' ? 'Trivy CRITICAL secret finding' : 'Trivy CRITICAL vulnerability finding';
  console.log(`::error title=${title}::${escapeCommandValue(summary)}`);
}
console.error(`Trivy found ${findings.length} CRITICAL vulnerability finding(s).`);
process.exit(1);
