package main

import "testing"

func TestNetworkBytesSumsNonLoopbackCounters(t *testing.T) {
	data := `Inter-| Receive | Transmit
 face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed
    lo: 999 0 0 0 0 0 0 0 999 0 0 0 0 0 0 0
  eth0: 1200 1 0 0 0 0 0 0 400 2 0 0 0 0 0 0
 veth1: 300 1 0 0 0 0 0 0 50 2 0 0 0 0 0 0
`
	received, sent, available := parseNetworkBytes(data)
	if !available || received != 1500 || sent != 450 {
		t.Fatalf("累计流量错误：received=%v sent=%v available=%v", received, sent, available)
	}
}

func TestNetworkBytesDoesNotPublishMissingOrPartialData(t *testing.T) {
	for _, data := range []string{
		"", "Inter-| Receive | Transmit", "eth0: 12 34",
		"eth0: invalid 0 0 0 0 0 0 0 10 0 0 0 0 0 0 0",
		"eth0: 10 0 0 0 0 0 0 0 -1 0 0 0 0 0 0 0",
	} {
		if _, _, available := parseNetworkBytes(data); available {
			t.Fatal("无效或不完整网络计数被当成真实数据")
		}
	}
	if received, sent, available := parseNetworkBytes("lo: 20 0 0 0 0 0 0 0 20 0 0 0 0 0 0 0"); !available || received != 0 || sent != 0 {
		t.Fatal("只有 loopback 时应返回有效的零外部流量")
	}
}
