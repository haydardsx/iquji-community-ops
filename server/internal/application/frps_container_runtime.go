package application

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
)

type managedFrpsContainer struct {
	ID       string
	Name     string
	State    string
	Image    string
	RunID    string
	TunnelID string
	Labels   map[string]string
}

func managedFrpsContainerName(serverID string) string {
	return "iquops-frps-node-" + sanitizeRuntimeName(serverID)
}

func inspectManagedFrpsContainer(ctx context.Context, client sshSessionClient, serverID string) (managedFrpsContainer, error) {
	return probeManagedFrpsContainer(func(command string) (string, error) {
		return remoteOutput(ctx, client, command)
	}, serverID)
}

func probeManagedFrpsContainer(run func(string) (string, error), serverID string) (managedFrpsContainer, error) {
	if !frpsResourceIDPattern.MatchString(serverID) {
		return managedFrpsContainer{}, errors.New("FRPS_SERVER_ID_INVALID")
	}
	want := managedFrpsContainerName(serverID)
	output, err := run("docker container ls -a --no-trunc --filter " + shellQuote("name="+want) + " --format '{{.ID}}|{{.Names}}'")
	if err != nil {
		return managedFrpsContainer{}, errors.New("FRPS_CONTAINER_PROBE_FAILED")
	}
	var id string
	for _, line := range nonEmptyLines(output) {
		candidateID, name, ok := strings.Cut(line, "|")
		if !ok || !frpsResourceIDPattern.MatchString(candidateID) || name == "" {
			return managedFrpsContainer{}, errors.New("FRPS_CONTAINER_PROBE_FAILED")
		}
		if name == want {
			if id != "" {
				return managedFrpsContainer{}, errors.New("FRPS_CONTAINER_CONFLICT")
			}
			id = candidateID
		}
	}
	if id == "" {
		return managedFrpsContainer{}, nil
	}
	const format = `{{json .Config.Labels}}{{println}}{{.State.Status}}{{println}}{{.Config.Image}}`
	data, err := run("docker container inspect --format " + shellQuote(format) + " " + shellQuote(id))
	parts := strings.Split(strings.TrimSuffix(data, "\n"), "\n")
	container := managedFrpsContainer{ID: id, Name: want}
	if err != nil || len(parts) != 3 || json.Unmarshal([]byte(parts[0]), &container.Labels) != nil || parts[1] == "" || parts[2] == "" {
		return managedFrpsContainer{}, errors.New("FRPS_CONTAINER_PROBE_FAILED")
	}
	container.State, container.Image = parts[1], parts[2]
	container.RunID = container.Labels["iquops.tunnelRunId"]
	container.TunnelID = container.Labels["iquops.tunnelId"]
	if container.State != "created" && container.State != "exited" && container.State != "running" {
		return managedFrpsContainer{}, errors.New("FRPS_CONTAINER_STATE_UNSUPPORTED")
	}
	if container.Labels["iquops.owner"] != "iquops" || container.Labels["iquops.component"] != "frps" ||
		container.Labels["iquops.serverId"] != serverID || container.Labels["iquops.lifecycle"] != "persistent" {
		return managedFrpsContainer{}, errors.New("FRPS_CONTAINER_OWNERSHIP_MISMATCH")
	}
	return container, nil
}

func (container managedFrpsContainer) installed() bool {
	return container.ID != "" && (container.State == "created" || container.State == "exited" || container.State == "running")
}

func managedFrpsContainerCreateCommand(serverID, image string) string {
	name := managedFrpsContainerName(serverID)
	return strings.Join([]string{
		"docker container create --name " + shellQuote(name) + " --restart unless-stopped",
		"--label iquops.owner=iquops --label iquops.component=frps --label iquops.lifecycle=persistent",
		"--label " + shellQuote("iquops.serverId="+serverID),
		"--label traefik.enable=false " + shellQuote(image),
	}, " ")
}

func managedFrpsContainerRunCommand(input FrpTunnelExecutionInput, current managedFrpsContainer) string {
	args := []string{
		"docker container run -d --name " + shellQuote(current.Name) + " --restart unless-stopped",
		"--label iquops.owner=iquops --label iquops.component=frps --label iquops.lifecycle=persistent",
		"--label " + shellQuote("iquops.serverId="+stringValue(input.Server["id"])),
		"--label " + shellQuote("iquops.tunnelId="+input.Run.TunnelID),
		"--label " + shellQuote("iquops.tunnelRunId="+input.Run.ID),
		"--mount " + shellQuote("type=bind,source="+input.Run.RemoteDir+",target=/etc/frp,readonly"),
		"--publish " + shellQuote("0.0.0.0:"+strconv.Itoa(input.Run.FrpsBindPort)+":"+strconv.Itoa(input.Run.FrpsBindPort)+"/tcp"),
	}
	for _, mapping := range input.Run.Mappings {
		port := frpMappingProxyPort(mapping)
		args = append(args, "--publish "+shellQuote("0.0.0.0:"+strconv.Itoa(port)+":"+strconv.Itoa(port)+"/tcp"))
	}
	return strings.Join(args, " ") + " " + shellQuote(current.Image) + " -c /etc/frp/frps.toml"
}

func createManagedFrpsContainer(ctx context.Context, client sshSessionClient, serverID, image string) (managedFrpsContainer, error) {
	if err := remoteFrpsRun(ctx, client, managedFrpsContainerCreateCommand(serverID, image)); err != nil {
		return managedFrpsContainer{}, errors.New("FRPS_CONTAINER_CREATE_FAILED")
	}
	container, err := inspectManagedFrpsContainer(ctx, client, serverID)
	if err != nil || !container.installed() || container.State == "running" || container.Image != image {
		return managedFrpsContainer{}, errors.New("FRPS_CONTAINER_POST_INSTALL_PROBE_FAILED")
	}
	return container, nil
}

func remoteFrpsRun(ctx context.Context, client sshSessionClient, command string) error {
	_, err := remoteOutput(ctx, client, command)
	return err
}

func frpsContainerRemoveCommand(container managedFrpsContainer) string {
	name := shellQuote(container.Name)
	return "if docker container inspect " + name + " >/dev/null 2>&1; then docker container rm -f " + name + " >/dev/null; fi; for attempt in $(seq 1 30); do if ! docker container inspect " + name + " >/dev/null 2>&1; then exit 0; fi; sleep 1; done; exit 1"
}

func frpsContainerIdleGuard(container managedFrpsContainer) error {
	if container.RunID != "" || container.TunnelID != "" || container.State == "running" {
		return errors.New("FRPS_PLUGIN_BLOCKED_REMOTE_TUNNEL")
	}
	if !container.installed() {
		return errors.New("FRPS_NOT_INSTALLED")
	}
	return nil
}
