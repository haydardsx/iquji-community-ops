package application

import (
	"errors"
	"net"
	"strconv"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// 核验服务器对外发布的实际端口。
func certificateGatewayAddresses(server domain.Object, httpPort, httpsPort int) (string, string, error) {
	host := strings.TrimSpace(stringValue(server["publicHost"]))
	if host == "" || strings.ContainsAny(host, "/\r\n\x00") {
		return "", "", errors.New("CERTIFICATE_GATEWAY_ADDRESS_REQUIRED")
	}
	httpPort = traefikExternalPort(server, "http", httpPort, httpsPort)
	httpsPort = traefikExternalPort(server, "https", httpPort, httpsPort)
	if httpPort < 1 || httpPort > 65535 || httpsPort < 1 || httpsPort > 65535 {
		return "", "", errors.New("CERTIFICATE_GATEWAY_ADDRESS_REQUIRED")
	}
	return net.JoinHostPort(host, strconv.Itoa(httpPort)), net.JoinHostPort(host, strconv.Itoa(httpsPort)), nil
}
