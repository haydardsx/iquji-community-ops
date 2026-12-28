package application

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func validatedRouteServiceWeight(service domain.Object) (int, error) {
	value, exists := service["weight"]
	if !exists {
		return 1, nil
	}
	if !integerInRange(value, 0, 2147483647) {
		return 0, errors.New("ROUTE_SERVICE_WEIGHT_INVALID")
	}
	return numberValue(value), nil
}

func validRoutePath(path string) bool {
	return strings.HasPrefix(path, "/") && !strings.ContainsAny(path, "\x00\r\n?#") && len(path) <= 1024
}

func filterObjectsWithoutID(items []domain.Object, id string) []domain.Object {
	next := make([]domain.Object, 0, len(items))
	for _, item := range items {
		if stringValue(item["id"]) != id {
			next = append(next, item)
		}
	}
	return next
}

func routeRevision(value any) string {
	encoded, _ := json.Marshal(value)
	digest := sha256.Sum256(encoded)
	return hex.EncodeToString(digest[:])[:24]
}
