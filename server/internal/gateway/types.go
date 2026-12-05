package gateway

import (
	"context"
	"errors"
	"time"
)

var ErrUnsupported = errors.New("GATEWAY_CAPABILITY_NOT_IMPLEMENTED")

type GatewayProvider interface {
	SyncRoute(context.Context, RouteSpec) (AppliedRevision, error)
	SyncRoutes(context.Context, RouteBatch) (AppliedRevision, error)
	BindCertificate(context.Context, CertificateBinding) (CertificateStatus, error)
	RemoveRoute(context.Context, RouteKey, string) (AppliedRevision, error)
	Status(context.Context) (Status, error)
	Capabilities() Capabilities
}

type Capabilities struct {
	Driver       string `json:"driver"`
	Routes       bool   `json:"routes"`
	Certificates bool   `json:"certificates"`
	AtomicBatch  bool   `json:"atomicBatch"`
	Health       bool   `json:"health"`
}
type RouteKey struct {
	ApplicationID string `json:"applicationId"`
	ID            string `json:"id"`
}
type Domain struct {
	ID      string `json:"id,omitempty"`
	Name    string `json:"name"`
	TLS     bool   `json:"tls"`
	Upgrade bool   `json:"upgrade,omitempty"`
}
type PathRule struct {
	Path              string `json:"path"`
	PathHandling      string `json:"pathHandling"`
	RewriteTargetPath string `json:"rewriteTargetPath,omitempty"`
}
type HealthPolicy struct {
	Protocol    string `json:"protocol,omitempty"`
	Path        string `json:"path"`
	StatusCodes []int  `json:"statusCodes"`
}
type BackendTarget struct {
	ID         string       `json:"id"`
	SlotKey    string       `json:"slotKey"`
	Generation string       `json:"generation"`
	Address    string       `json:"address"`
	Port       int          `json:"port"`
	Weight     int          `json:"weight"`
	State      string       `json:"state"`
	Scheme     string       `json:"scheme,omitempty"`
	Health     HealthPolicy `json:"health"`
}

// BackendSource 固定已批准的 Swarm 服务归属；运行时仅可发现该服务的 task。
type BackendSource struct {
	ServiceName        string       `json:"serviceName,omitempty"`
	LogicalServiceName string       `json:"logicalServiceName,omitempty"`
	PortName           string       `json:"portName,omitempty"`
	Component          string       `json:"component,omitempty"`
	OwnerID            string       `json:"ownerId,omitempty"`
	ServiceID          string       `json:"serviceId"`
	SlotKey            string       `json:"slotKey"`
	Generation         string       `json:"generation"`
	NetworkID          string       `json:"networkId"`
	Port               int          `json:"port"`
	Weight             int          `json:"weight"`
	Replicas           int          `json:"replicas"`
	Health             HealthPolicy `json:"health"`
}
type Redirect struct {
	Scheme     string `json:"scheme"`
	TargetHost string `json:"targetHost"`
	TargetPort int    `json:"targetPort,omitempty"`
	Permanent  bool   `json:"permanent"`
}
type BackendTransport struct {
	ServerName  string `json:"serverName"`
	RootCA      string `json:"rootCA"`
	Certificate string `json:"certificate"`
	Key         string `json:"key"`
}
type RouteSpec struct {
	HTTPSOnly        bool              `json:"httpsOnly,omitempty"`
	BackendTransport *BackendTransport `json:"backendTransport,omitempty"`
	ID               string            `json:"id"`
	ApplicationID    string            `json:"applicationId"`
	Revision         string            `json:"revision"`
	ExpectedRevision string            `json:"expectedRevision,omitempty"`
	Marker           string            `json:"marker,omitempty"`
	Domains          []Domain          `json:"domains"`
	Rules            []PathRule        `json:"rules"`
	Targets          []BackendTarget   `json:"targets"`
	Sources          []BackendSource   `json:"sources,omitempty"`
	Redirect         *Redirect         `json:"redirect,omitempty"`
}
type RouteBatch struct {
	ApplicationID    string      `json:"applicationId"`
	Revision         string      `json:"revision"`
	ExpectedRevision string      `json:"expectedRevision,omitempty"`
	Routes           []RouteSpec `json:"routes"`
}
type AppliedRevision struct {
	ApplicationID string    `json:"applicationId"`
	Revision      string    `json:"revision"`
	AppliedAt     time.Time `json:"appliedAt"`
}
type CertificateBinding struct {
	Domain  string `json:"domain"`
	CertPEM string `json:"certPEM"`
	KeyPEM  string `json:"keyPEM"`
}
type CertificateStatus struct {
	Domain      string    `json:"domain"`
	Fingerprint string    `json:"fingerprint"`
	ExpiresAt   time.Time `json:"expiresAt"`
}
type TargetHealth struct {
	Healthy    bool      `json:"healthy"`
	Successes  int       `json:"successes"`
	Failures   int       `json:"failures"`
	ObservedAt time.Time `json:"observedAt"`
}
type Status struct {
	Driver         string                     `json:"driver"`
	Applications   map[string]AppliedRevision `json:"applications"`
	Routes         map[string]RouteSpec       `json:"routes"`
	Targets        map[string]TargetHealth    `json:"targets"`
	RuntimeTargets map[string][]BackendTarget `json:"runtimeTargets,omitempty"`
	LastError      string                     `json:"lastError,omitempty"`
}

// RouteTargets 返回当前修订实际发现的目标，尚未发现时回退到声明目标。
func (s Status) RouteTargets(route RouteSpec) []BackendTarget {
	if targets, ok := s.RuntimeTargets[runtimeTargetKey(route)]; ok {
		return targets
	}
	return route.Targets
}

// TargetHealth 按完整探测身份读取结果，避免不同代际、地址或检查策略串用状态。
func (s Status) TargetHealth(applicationID string, target BackendTarget) (TargetHealth, bool) {
	health, ok := s.Targets[healthKey(applicationID, target)]
	return health, ok
}

type Snapshot struct {
	Applications   map[string]AppliedRevision `json:"applications"`
	Routes         map[string]RouteSpec       `json:"routes"`
	Targets        map[string]TargetHealth    `json:"targets"`
	RuntimeTargets map[string][]BackendTarget `json:"runtimeTargets,omitempty"`
}
type IngressDriver interface {
	Apply(context.Context, Snapshot) error
	BindCertificate(context.Context, CertificateBinding) (CertificateStatus, error)
	Capabilities() Capabilities
}

// SingleNodeGatewayAdapter 只负责连接单个 Tiny SLB，不保存第二份路由真相。
type SingleNodeGatewayAdapter struct{ GatewayProvider }

type CloudSLBAdapter struct{}

func (CloudSLBAdapter) Capabilities() Capabilities { return Capabilities{Driver: "cloud-slb"} }
func (CloudSLBAdapter) SyncRoute(context.Context, RouteSpec) (AppliedRevision, error) {
	return AppliedRevision{}, ErrUnsupported
}
func (CloudSLBAdapter) SyncRoutes(context.Context, RouteBatch) (AppliedRevision, error) {
	return AppliedRevision{}, ErrUnsupported
}
func (CloudSLBAdapter) BindCertificate(context.Context, CertificateBinding) (CertificateStatus, error) {
	return CertificateStatus{}, ErrUnsupported
}
func (CloudSLBAdapter) RemoveRoute(context.Context, RouteKey, string) (AppliedRevision, error) {
	return AppliedRevision{}, ErrUnsupported
}
func (CloudSLBAdapter) Status(context.Context) (Status, error) { return Status{}, ErrUnsupported }

type UnsupportedDriver struct{ Name string }

func (d UnsupportedDriver) Capabilities() Capabilities          { return Capabilities{Driver: d.Name} }
func (UnsupportedDriver) Apply(context.Context, Snapshot) error { return ErrUnsupported }
func (UnsupportedDriver) BindCertificate(context.Context, CertificateBinding) (CertificateStatus, error) {
	return CertificateStatus{}, ErrUnsupported
}

func (a *SingleNodeGatewayAdapter) RemoveCertificate(ctx context.Context, domain, fingerprint string) error {
	p, ok := a.GatewayProvider.(interface {
		RemoveCertificate(context.Context, string, string) error
	})
	if !ok {
		return ErrUnsupported
	}
	return p.RemoveCertificate(ctx, domain, fingerprint)
}

func (a *SingleNodeGatewayAdapter) HealthTick(ctx context.Context) (Status, error) {
	health, ok := a.GatewayProvider.(interface {
		HealthTick(context.Context) (Status, error)
	})
	if !ok {
		return Status{}, ErrUnsupported
	}
	return health.HealthTick(ctx)
}
