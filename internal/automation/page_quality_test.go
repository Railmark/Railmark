package automation

import "testing"

func TestIsErrorPage(t *testing.T) {
	cases := []struct {
		title, text string
		want        bool
	}{
		{"云效 项目协作 Projex", "项目不存在或已经彻底删除", true},
		{"云效 项目协作 Projex", "概览\n需求\n任务\n工作项\n版本", true},
		{"404 Not Found", "The requested page was not found.", true},
		{"403", "没有权限访问该资源", true},
		{"Internal Server Error", "Something went wrong", true},
		{"页面不存在", "您访问的页面不存在", true},
		{"小时达运单数据上报需求", "一、问题背景\n客户无法在企服平台打印存根。二、范围\n上报运单数据。", false},
		{"需求评审", "正文较短但没有错误页用语", false},
		{"正常标题", "", false},
	}
	for _, c := range cases {
		if got := isErrorPage(c.title, c.text); got != c.want {
			t.Errorf("isErrorPage(%q, %q) = %v, want %v", c.title, c.text, got, c.want)
		}
	}
	// A long requirement that mentions an error phrase in the appendix should pass.
	long := "一、问题背景\n客户需要在平台打印运单存根。" + "说明若干。"
	for len([]rune(long)) < 900 {
		long += "补充业务规则与字段说明，避免误判。"
	}
	long += "附录：若项目不存在则忽略该条同步。"
	if isErrorPage("小时达运单数据上报需求", long) {
		t.Fatal("long requirement mentioning 项目不存在 late in the text was treated as an error page")
	}
	// Chrome-heavy 404: long nav text, but the error phrase is in the opening copy.
	chrome := "项目不存在或已经彻底删除。返回首页。"
	for len([]rune(chrome)) < 900 {
		chrome += "导航 工作项 项目 设置 报表 "
	}
	if !isErrorPage("云效 项目协作 Projex", chrome) {
		t.Fatal("chrome-heavy 404 was not treated as an error page")
	}
}
