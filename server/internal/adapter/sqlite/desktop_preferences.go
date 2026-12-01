package sqlite

import "context"

func (s *Store) DesktopPreferences(ctx context.Context) (map[string]string, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT preference_key, preference_value FROM desktop_preferences")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := map[string]string{}
	for rows.Next() {
		var key, value string
		if err := rows.Scan(&key, &value); err != nil {
			return nil, err
		}
		result[key] = value
	}
	return result, rows.Err()
}

func (s *Store) SetDesktopPreference(ctx context.Context, key, value string) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO desktop_preferences(preference_key, preference_value)
		VALUES(?, ?) ON CONFLICT(preference_key) DO UPDATE SET preference_value=excluded.preference_value`, key, value)
	return err
}
