package application

import "strings"

// 命令参数必须保留重复选项、空值与空白，只有各参数内部进行 shell 转义。
func shellQuotedArguments(values []string) string {
	quoted := make([]string, len(values))
	for index, value := range values {
		quoted[index] = shellQuote(value)
	}
	return strings.Join(quoted, " ")
}
