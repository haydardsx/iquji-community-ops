package sqlite

import (
	"context"
	"errors"
)

type WALCheckpointStats struct {
	Busy               int `json:"busy"`
	LogFrames          int `json:"logFrames"`
	CheckpointedFrames int `json:"checkpointedFrames"`
}

func (s *Store) CheckpointWAL(ctx context.Context) (WALCheckpointStats, error) {
	var result WALCheckpointStats
	err := s.db.QueryRowContext(ctx, "PRAGMA wal_checkpoint(TRUNCATE)").Scan(&result.Busy, &result.LogFrames, &result.CheckpointedFrames)
	if err != nil {
		return result, err
	}
	if result.Busy != 0 || result.LogFrames > result.CheckpointedFrames {
		return result, errors.New("SQLITE_WAL_CHECKPOINT_INCOMPLETE")
	}
	return result, nil
}

func (s *Store) CompactDatabase(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, "VACUUM")
	return err
}

func (s *Store) IntegrityCheck(ctx context.Context) (string, error) {
	var result string
	if err := s.db.QueryRowContext(ctx, "PRAGMA integrity_check").Scan(&result); err != nil {
		return "", err
	}
	if result != "ok" {
		return result, errors.New("SQLITE_INTEGRITY_CHECK_FAILED")
	}
	return result, nil
}
