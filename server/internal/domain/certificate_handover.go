package domain

func certificateHandoverBlocker(state State, candidate Task) (string, string) {
	for _, server := range state.Servers {
		owner := StringValue(server["certificateHandoverRecoveryOperationId"])
		if owner == "" || owner == candidate.ID {
			continue
		}
		for _, task := range state.Tasks {
			if task.ID == owner && TaskLocksConflict(TaskResources(state, candidate), TaskResources(state, task)) {
				return owner, "等待网关证书负责人恢复核验"
			}
		}
	}
	return "", ""
}
