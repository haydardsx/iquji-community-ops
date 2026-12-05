package application

import "testing"

func TestPluginShellArgumentsPreserveRepeatedFlagsAndValues(t *testing.T) {
	args := []string{"docker", "service", "create", "--mount", "first", "--mount", "second", "--env", "KEY= value ", "--env", "EMPTY=", "", "literal'quote"}
	got := shellQuotedArguments(args)
	want := "'docker' 'service' 'create' '--mount' 'first' '--mount' 'second' '--env' 'KEY= value ' '--env' 'EMPTY=' '' 'literal'\\''quote'"
	if got != want {
		t.Fatalf("命令参数被改变：%s", got)
	}
}
