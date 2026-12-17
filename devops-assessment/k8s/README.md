# Local Kubernetes

## Requirements and apply

A local cluster (kind, k3d, or minikube), kubectl with Kustomize support, metrics-server for HPA, and Docker are required. This path is local; it requires no cloud account or credit card.

Build and load the image into kind (substitute the cluster name if different):

```bash
cd devops-assessment
npm ci && npm run build
# With Docker available:
docker build -t devops-assessment:local -f Dockerfile .
kind load docker-image devops-assessment:local
kubectl apply -k k8s/overlays/local
kubectl -n devops-assessment rollout status deployment/assessment-app
kubectl -n devops-assessment get pods,svc,hpa
kubectl -n devops-assessment port-forward service/assessment-app 8080:80
```

In a second terminal, verify `curl -fsS http://localhost:8080/health`, `/`, and `/metrics`. The Deployment requests two replicas and the Service remains ClusterIP; port-forward is the documented ingress alternative.

`hpa.yaml` requires metrics-server. On kind, install/enable metrics-server using its upstream maintained instructions before expecting CPU scaling. `kubectl get hpa` showing `<unknown>` indicates missing metrics data, not a working scale test.

## Secret handling

The assessment service requires no secret values. The manifests deliberately contain no committed Kubernetes Secret. Create one only when a real secret-bearing feature exists, using a private terminal input, a local untracked file, or an external secret manager; do not put values in Git or shell history. Example interface:

```bash
kubectl -n devops-assessment create secret generic assessment-app-secret \
  --from-literal=THIRD_PARTY_TOKEN="$THIRD_PARTY_TOKEN"
```

Kubernetes Secret objects are base64-encoded, not encrypted by that encoding. Restrict RBAC; enable encryption at rest and prefer a secret manager integration for shared/production clusters. A local cluster Secret is still visible to cluster administrators.

## Rollout and rollback demonstration

After building a new immutable image digest and loading it into the cluster, update the Deployment image and watch the rollout:

```bash
kubectl -n devops-assessment set image deployment/assessment-app \
  assessment-app=devops-assessment@sha256:<new-image-digest>
kubectl -n devops-assessment rollout status deployment/assessment-app
kubectl -n devops-assessment rollout history deployment/assessment-app
kubectl -n devops-assessment rollout undo deployment/assessment-app
kubectl -n devops-assessment rollout status deployment/assessment-app
```

For a local image without a registry digest, use distinct version tags (for example `devops-assessment:1.0.1`) and load each image before the rollout. Keep `maxUnavailable: 0` and verify readiness and request success throughout. Capture actual command output from a local cluster; never present these commands as evidence of a rollout unless run.

## Production EKS differences

Use an EKS-managed control plane and private worker subnets, AWS Load Balancer Controller or an approved ingress controller, external secret integration (Secrets Manager/Parameter Store), IRSA or EKS Pod Identity for AWS access, metrics-server and node autoscaling, network policies, a registry with immutable digests, and a managed logging/monitoring strategy. Add cost guardrails and destroy ephemeral assessment resources promptly. Do not provision EKS for this no-funding local exercise.
