package main

import (
	"os"
	"strconv"
	"strings"
)

func networkBytes() (received, sent float64, available bool) {
	data, err := os.ReadFile("/proc/net/dev")
	if err != nil {
		return 0, 0, false
	}
	return parseNetworkBytes(string(data))
}

// 按当前非 loopback 网卡汇总内核累计字节数；不将累计量伪装为网络速率。
// 虚拟接口也计入，接口重建或主机重启会导致累计量归零。
func parseNetworkBytes(data string) (received, sent float64, available bool) {
	for _, line := range strings.Split(data, "\n") {
		name, values, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		fields := strings.Fields(values)
		if strings.TrimSpace(name) == "" || len(fields) < 16 {
			return 0, 0, false
		}
		rx, rxErr := strconv.ParseUint(fields[0], 10, 64)
		tx, txErr := strconv.ParseUint(fields[8], 10, 64)
		if rxErr != nil || txErr != nil {
			return 0, 0, false
		}
		available = true
		if strings.TrimSpace(name) == "lo" {
			continue
		}
		received += float64(rx)
		sent += float64(tx)
	}
	return received, sent, available
}
