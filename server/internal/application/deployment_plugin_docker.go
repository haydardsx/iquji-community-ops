package application

import (
	"strings"
)

func dockerInitializationScript(script string) string {
	lines := strings.Split(script, "\n")
	for i, line := range lines {
		if strings.HasPrefix(line, "conflicts=") {
			lines[i] = "conflicts=''"
		}
	}
	return "set -e\ndocker_presence=$(" + dockerPresenceCommand + ")\n" +
		"test \"$docker_presence\" = missing || { printf 'SERVER_DOCKER_REQUIRED\\n'; exit 7; }\n" + strings.Join(lines, "\n")
}
