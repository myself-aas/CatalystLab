import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from '../devops-assessment/node_modules/yaml/dist/index.js';

const root = new URL('../devops-assessment/observability/', import.meta.url);
const yaml = (path) => parse(readFileSync(new URL(path, root), 'utf8'));
const compose = yaml('compose.yaml');
const six = ['prometheus', 'grafana', 'loki', 'alloy', 'node-exporter', 'cadvisor'];
for (const name of six) {
  assert.ok(compose.services[name], `missing service ${name}`);
  assert.ok(compose.services[name].image?.includes(':'), `${name} image tag must be explicit`);
  assert.ok(compose.services[name].networks?.includes('monitoring'), `${name} must use monitoring network`);
}
const exposed = Object.entries(compose.services).filter(([, service]) => service.ports).map(([name]) => name);
assert.deepEqual(exposed, ['grafana'], 'Grafana must be the only published service');
assert.equal(compose.networks.monitoring.internal, true);
assert.equal(compose.services.grafana.ports[0], '${GRAFANA_BIND_ADDRESS:-127.0.0.1}:3001:3000');
assert.ok(compose.services.grafana.environment.GF_SECURITY_ADMIN_USER.includes('${GRAFANA_ADMIN_USER:?'));
assert.ok(compose.services.grafana.environment.GF_SECURITY_ADMIN_PASSWORD.includes('${GRAFANA_ADMIN_PASSWORD:?'));

const prometheus = yaml('prometheus/prometheus.yml');
assert.equal(prometheus.global.scrape_interval, '15s');
const targets = prometheus.scrape_configs.flatMap((job) => job.static_configs.flatMap((config) => config.targets));
for (const target of ['assessment-app:3000', 'node-exporter:9100', 'cadvisor:8080']) assert.ok(targets.includes(target));
assert.ok(compose.services.prometheus.command.includes('--storage.tsdb.retention.time=15d'));
const loki = yaml('loki/loki.yml');
assert.equal(loki.limits_config.retention_period, '168h');
assert.equal(loki.compactor.retention_enabled, true);
assert.equal(loki.compactor.delete_request_store, 'filesystem');

const alerts = yaml('prometheus/alerts.yml').groups.flatMap((group) => group.rules);
const expectedAlerts = ['AssessmentAppDown', 'AssessmentHighErrorRate', 'AssessmentHostDiskHigh', 'AssessmentContainerMemoryNearLimit'];
for (const name of expectedAlerts) assert.ok(alerts.some((rule) => rule.alert === name), `missing alert ${name}`);
assert.equal(alerts.find((rule) => rule.alert === 'AssessmentAppDown').for, '1m');
assert.equal(alerts.find((rule) => rule.alert === 'AssessmentHighErrorRate').for, '5m');
assert.equal(alerts.find((rule) => rule.alert === 'AssessmentHostDiskHigh').for, '10m');
assert.equal(alerts.find((rule) => rule.alert === 'AssessmentContainerMemoryNearLimit').for, '5m');
for (const filename of ['application.json', 'host.json', 'containers.json']) {
  const dashboard = JSON.parse(readFileSync(new URL(`grafana/dashboards/${filename}`, root), 'utf8'));
  assert.ok(dashboard.panels.length, `${filename} should contain panels`);
}
const alloy = readFileSync(new URL('alloy/config.alloy', root), 'utf8');
for (const fragment of ['discovery.docker', 'stage.json', 'stage.labels', 'stage.structured_metadata', 'loki.write']) assert.ok(alloy.includes(fragment));
console.log('PASS: local observability stack contract');
