package model

type GitSnapshot struct {
	DirectoryID    int64       `json:"directoryId"`
	CheckedAt      string      `json:"checkedAt"`
	Issue          string      `json:"issue"`
	Branch         string      `json:"branch"`
	Head           string      `json:"head"`
	Upstream       string      `json:"upstream"`
	PushTarget     string      `json:"pushTarget"`
	TrackingKnown  bool        `json:"trackingKnown"`
	Ahead          int         `json:"ahead"`
	Behind         int         `json:"behind"`
	Staged         int         `json:"staged"`
	Unstaged       int         `json:"unstaged"`
	Untracked      int         `json:"untracked"`
	Conflicted     int         `json:"conflicted"`
	InProgressOp   string      `json:"inProgressOp"`
	AbortAllowed   bool        `json:"abortAllowed,omitempty"`
	AbortIssue     string      `json:"abortIssue,omitempty"`
	StashCount     int         `json:"stashCount"`
	Remote         string      `json:"remote"`
	BaseIssue      string      `json:"baseIssue"`
	Commits        []GitCommit `json:"commits"`
	MoreCommits    bool        `json:"moreCommits"`
	HistoryIssue   string      `json:"historyIssue"`
	ReleaseCommits []GitCommit `json:"releaseCommits"`
	ReleaseBase    string      `json:"releaseBase"`
	MoreRelease    bool        `json:"moreRelease"`
	Branches       []GitBranch `json:"branches"`
	BranchesIssue  string      `json:"branchesIssue"`
	FetchError     string      `json:"fetchError"`
}

// DeliveryGit 是一个交付（需求 × 目录 × 分组）相对目标合入分支的未合并情况。
// UnmergedBase 为空表示没有计算（未配置目标分支或读取失败）；不以 origin/ 开头表示退回了本地目标分支。
type DeliveryGit struct {
	RequirementID int64  `json:"requirementId"`
	DirectoryID   int64  `json:"directoryId"`
	Group         string `json:"group"`
	UnmergedCount int    `json:"unmergedCount"`
	UnmergedBase  string `json:"unmergedBase"`
	Issue         string `json:"issue"`
	FetchedAt     string `json:"fetchedAt"`
}

type GitCommit struct {
	Hash     string `json:"hash"`
	FullHash string `json:"fullHash"`
	Date     string `json:"date"`
	Author   string `json:"author"`
	Subject  string `json:"subject"`
	Body     string `json:"body"`
	Parents  string `json:"parents"`
}

type GitBranch struct {
	Ref    string `json:"ref"`
	Name   string `json:"name"`
	Remote bool   `json:"remote"`
}

type GitHistory struct {
	Head       string         `json:"head"`
	Commits    []GitCommit    `json:"commits"`
	More       bool           `json:"more"`
	Comparison *GitComparison `json:"comparison,omitempty"`
}

type GitComparison struct {
	Base      string      `json:"base"`
	BaseLabel string      `json:"baseLabel"`
	Commits   []GitCommit `json:"commits"`
	More      bool        `json:"more"`
	Issue     string      `json:"issue"`
}

type GitChangedFile struct {
	Path    string `json:"path"`
	OldPath string `json:"oldPath"`
	Status  string `json:"status"`
}

type GitCommitFiles struct {
	Parent string           `json:"parent"`
	Files  []GitChangedFile `json:"files"`
}

type GitFilePatch struct {
	Patch string `json:"patch"`
	Issue string `json:"issue"`
}

type GitWorktreeFile struct {
	Path           string `json:"path"`
	IndexStatus    string `json:"indexStatus"`
	WorktreeStatus string `json:"worktreeStatus"`
	Conflicted     bool   `json:"conflicted"`
	Untracked      bool   `json:"untracked"`
}

type GitStashEntry struct {
	Ref     string `json:"ref"`
	Date    string `json:"date"`
	Message string `json:"message"`
}

type GitBatchFetchResult struct {
	DirectoryID int64  `json:"directoryId"`
	FetchedAt   string `json:"fetchedAt"`
	Error       string `json:"error"`
}

type GitConflictCheck struct {
	Clean            bool     `json:"clean"`
	BaseRef          string   `json:"baseRef"`
	TargetRef        string   `json:"targetRef"`
	ConflictingFiles []string `json:"conflictingFiles"`
	Issue            string   `json:"issue"`
}

type GitDeliverySummary struct {
	Title    string `json:"title"`
	Markdown string `json:"markdown"`
}
