import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseAllDocuments } from 'yaml';

const root = fileURLToPath(new URL('../k8s/base/', import.meta.url));
const readYaml = (name: string) => {
  const path = `${root}/${name}`;
  return existsSync(path) ? parseAllDocuments(readFileSync(path, 'utf8')).map((doc) => doc.toJSON() as Record<string, unknown>) : [];
};

describe('local Kubernetes manifest policy', () => {
  it('runs two non-root replicas with probes, rolling strategy and bounded resources', () => {
    const deployment = readYaml('deployment.yaml').find((resource) => resource.kind === 'Deployment') as any;
    expect(deployment?.spec?.replicas).toBeGreaterThanOrEqual(2);
    expect(deployment?.spec?.strategy?.type).toBe('RollingUpdate');
    expect(deployment?.spec?.strategy?.rollingUpdate).toMatchObject({ maxUnavailable: 0, maxSurge: 1 });
    const container = deployment?.spec?.template?.spec?.containers?.[0];
    expect(container?.readinessProbe?.httpGet?.path).toBe('/health');
    expect(container?.livenessProbe?.httpGet?.path).toBe('/health');
    expect(container?.resources?.requests).toMatchObject({ cpu: '100m', memory: '128Mi' });
    expect(container?.resources?.limits).toMatchObject({ cpu: '500m', memory: '256Mi' });
    expect(container?.securityContext).toMatchObject({ runAsNonRoot: true, runAsUser: 10001, readOnlyRootFilesystem: true, allowPrivilegeEscalation: false });
    expect(container?.securityContext?.capabilities?.drop).toContain('ALL');
  });

  it('wires a matching Service, ConfigMap and CPU HPA without committing secret values', () => {
    const service = readYaml('service.yaml').find((resource) => resource.kind === 'Service') as any;
    const config = readYaml('configmap.yaml').find((resource) => resource.kind === 'ConfigMap') as any;
    const hpa = readYaml('hpa.yaml').find((resource) => resource.kind === 'HorizontalPodAutoscaler') as any;
    const deploymentSource = readFileSync(`${root}/deployment.yaml`, 'utf8');
    expect(service?.spec?.ports).toContainEqual(expect.objectContaining({ port: 80, targetPort: 3000 }));
    expect(service?.spec?.selector).toMatchObject({ app: 'assessment-app' });
    expect(deploymentSource).toContain('configMapRef:');
    expect(config?.data).toMatchObject({ PORT: '3000', LOG_LEVEL: 'info' });
    expect(hpa?.spec?.scaleTargetRef?.name).toBe('assessment-app');
    expect(hpa?.spec?.metrics?.[0]?.resource?.name).toBe('cpu');
    expect(deploymentSource).not.toMatch(/^\s+(?:password|token|secret)\s*:/im);
  });
});
