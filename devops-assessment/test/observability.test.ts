import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = fileURLToPath(new URL('../observability/', import.meta.url));
const readText = (path: string) => existsSync(`${root}/${path}`) ? readFileSync(`${root}/${path}`, 'utf8') : '';
const readYaml = (path: string) => (parse(readText(path)) ?? {}) as Record<string, any>;

describe('local observability-as-code contract', () => {
  it('pins six mandatory services, exposes only loopback Grafana and uses an internal network', () => {
    const compose = readYaml('compose.yaml');
    const services = compose.services ?? {};
    for (const serviceName of ['prometheus', 'grafana', 'loki', 'alloy', 'node-exporter', 'cadvisor']) {
      expect(services[serviceName], `missing service ${serviceName}`).toBeDefined();
      expect(services[serviceName].image).toMatch(/:[^\s]+$/);
      expect(services[serviceName].networks).toContain('monitoring');
    }
    const publishers = Object.entries(services).filter(([, service]) => Array.isArray((service as any).ports)).map(([name]) => name);
    expect(publishers).toEqual(['grafana']);
    expect(services.grafana.ports).toContain('${GRAFANA_BIND_ADDRESS:-127.0.0.1}:3001:3000');
    expect(services.grafana.environment.GF_SECURITY_ADMIN_USER).toContain('${GRAFANA_ADMIN_USER:?');
    expect(services.grafana.environment.GF_SECURITY_ADMIN_PASSWORD).toContain('${GRAFANA_ADMIN_PASSWORD:?');
    expect(compose.networks.monitoring.internal).toBe(true);
  });

  it('scrapes app/node/container metrics at 15 seconds with bounded retention', () => {
    const prometheus = readYaml('prometheus/prometheus.yml');
    const targets = prometheus.scrape_configs.flatMap((job: any) => job.static_configs.flatMap((config: any) => config.targets));
    expect(prometheus.global.scrape_interval).toBe('15s');
    expect(targets).toEqual(expect.arrayContaining(['assessment-app:3000', 'node-exporter:9100', 'cadvisor:8080']));
    const compose = readYaml('compose.yaml');
    expect(compose.services.prometheus.command.join(' ')).toContain('retention.time=15d');
    const loki = readYaml('loki/loki.yml');
    expect(loki.limits_config.retention_period).toBe('168h');
    expect(loki.compactor.retention_enabled).toBe(true);
    expect(loki.compactor.delete_request_store).toBe('filesystem');
  });

  it('provisions Grafana datasources/dashboards, Loki JSON log fields and four alerts', () => {
    const sources = readYaml('grafana/provisioning/datasources/datasources.yml');
    expect(sources.datasources.map((source: any) => source.type)).toEqual(expect.arrayContaining(['prometheus', 'loki']));
    const providers = readYaml('grafana/provisioning/dashboards/dashboards.yml');
    expect(providers.providers[0].options.path).toBe('/var/lib/grafana/dashboards');
    const alloy = readText('alloy/config.alloy');
    expect(alloy).toContain('discovery.docker');
    expect(alloy).toContain('stage.json');
    expect(alloy).toContain('loki.write');
    expect(alloy).toContain('route');
    expect(alloy).toContain('UnixMs');
    expect(alloy).toContain('message   = "msg"');
    const rules = readYaml('prometheus/alerts.yml');
    const alerts = rules.groups.flatMap((group: any) => group.rules);
    expect(alerts.map((alert: any) => alert.alert)).toEqual(expect.arrayContaining([
      'AssessmentAppDown', 'AssessmentHighErrorRate', 'AssessmentHostDiskHigh', 'AssessmentContainerMemoryNearLimit',
    ]));
    expect(alerts.every((alert: any) => Boolean(alert.for))).toBe(true);
    expect(alerts.find((alert: any) => alert.alert === 'AssessmentAppDown').expr).toContain('absent(up');
    expect(alerts.find((alert: any) => alert.alert === 'AssessmentHighErrorRate').expr).toContain('status_code=~"5.."');
    for (const dashboard of ['application.json', 'host.json', 'containers.json']) {
      const value = JSON.parse(readText(`grafana/dashboards/${dashboard}`));
      expect(value.panels.length).toBeGreaterThan(0);
    }
  });
});
