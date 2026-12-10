package railmark

type Version struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	State       string `json:"state"`
	StartDate   string `json:"startDate"`
	ReleaseDate string `json:"releaseDate"`
	Description string `json:"description"`
	SortOrder   int64  `json:"sortOrder"`
	Pinned      bool   `json:"pinned"`
	Health      string `json:"health"`
}

type Project struct {
	ID                int64       `json:"id"`
	Name              string      `json:"name"`
	SortOrder         int64       `json:"sortOrder"`
	DefaultGroup      string      `json:"defaultGroup"`
	DefaultBaseBranch string      `json:"defaultBaseBranch"`
	BranchPrefix      string      `json:"branchPrefix"`
	VerifyCommand     string      `json:"verifyCommand"`
	Directories       []Directory `json:"directories"`
}

type Directory struct {
	ID        int64  `json:"id"`
	ProjectID int64  `json:"projectId"`
	Path      string `json:"path"`
	Remote    string `json:"remote"`
}

type DirectoryPreview struct {
	Path        string `json:"path"`
	Name        string `json:"name"`
	Remote      string `json:"remote"`
	Branch      string `json:"branch"`
	ProjectID   int64  `json:"projectId"`
	DirectoryID int64  `json:"directoryId"`
}

type ScannedRepoPreview struct {
	Path               string `json:"path"`
	Name               string `json:"name"`
	Remote             string `json:"remote"`
	Branch             string `json:"branch"`
	AlreadyImported    bool   `json:"alreadyImported"`
	MatchedProjectID   int64  `json:"matchedProjectId"`
	MatchedProjectName string `json:"matchedProjectName"`
	SuggestedGroup     string `json:"suggestedGroup"`
	DefaultBaseBranch  string `json:"defaultBaseBranch"`
	VerifyCommand      string `json:"verifyCommand"`
}

type ProjectImportPreview struct {
	Path               string               `json:"path"`
	Name               string               `json:"name"`
	IsGit              bool                 `json:"isGit"`
	Remote             string               `json:"remote"`
	Branch             string               `json:"branch"`
	DirtyCount         int                  `json:"dirtyCount"`
	MatchedProjectID   int64                `json:"matchedProjectId"`
	MatchedProjectName string               `json:"matchedProjectName"`
	MatchedDirectoryID int64                `json:"matchedDirectoryId"`
	SuggestedGroup     string               `json:"suggestedGroup"`
	DefaultBaseBranch  string               `json:"defaultBaseBranch"`
	SuggestedPrefix    string               `json:"suggestedPrefix"`
	VerifyCandidates   []string             `json:"verifyCandidates"`
	ChildRepos         []ScannedRepoPreview `json:"childRepos"`
}

type ProjectSettingsInput struct {
	Name              string `json:"name"`
	DefaultGroup      string `json:"defaultGroup"`
	DefaultBaseBranch string `json:"defaultBaseBranch"`
	BranchPrefix      string `json:"branchPrefix"`
	VerifyCommand     string `json:"verifyCommand"`
}

type ImportProjectInput struct {
	Path              string `json:"path"`
	ProjectID         int64  `json:"projectId"`
	Name              string `json:"name"`
	DefaultGroup      string `json:"defaultGroup"`
	DefaultBaseBranch string `json:"defaultBaseBranch"`
	BranchPrefix      string `json:"branchPrefix"`
	VerifyCommand     string `json:"verifyCommand"`
}

type Requirement struct {
	ID             int64      `json:"id"`
	VersionID      int64      `json:"versionId"`
	Key            string     `json:"key"`
	ParentID       int64      `json:"parentId"`
	Title          string     `json:"title"`
	Category       string     `json:"category"`
	Direction      string     `json:"direction"`
	State          string     `json:"state"`
	Priority       string     `json:"priority"`
	Assignee       string     `json:"assignee"`
	Labels         []string   `json:"labels"`
	SortOrder      int64      `json:"sortOrder"`
	Background     string     `json:"background"`
	Implementation string     `json:"implementation"`
	Scope          string     `json:"scope"`
	Acceptance     string     `json:"acceptance"`
	SourceURL      string     `json:"sourceUrl"`
	UpdatedAt      string     `json:"updatedAt"`
	LatestLog      string     `json:"latestLog"`
	Projects       []Delivery `json:"projects"`
}

type Delivery struct {
	DirectoryID int64    `json:"directoryId"`
	ProjectID   int64    `json:"projectId"`
	ProjectName string   `json:"projectName"`
	Path        string   `json:"path"`
	Group       string   `json:"group"`
	State       string   `json:"state"`
	Branch      string   `json:"branch"`
	BaseBranch  string   `json:"baseBranch"`
	PushTarget  string   `json:"pushTarget"`
	Conflicts   []string `json:"conflicts"`
}

type SaveRequirementInput struct {
	ID             int64         `json:"id"`
	VersionID      int64         `json:"versionId"`
	ParentID       int64         `json:"parentId"`
	Title          string        `json:"title"`
	Category       string        `json:"category"`
	Direction      string        `json:"direction"`
	State          string        `json:"state"`
	Priority       string        `json:"priority"`
	Assignee       string        `json:"assignee"`
	Labels         []string      `json:"labels"`
	Background     string        `json:"background"`
	Implementation string        `json:"implementation"`
	Scope          string        `json:"scope"`
	Acceptance     string        `json:"acceptance"`
	SourceURL      string        `json:"sourceUrl"`
	Projects       []ProjectLink `json:"projects"`
}

type RequirementMetaInput struct {
	Priority string   `json:"priority"`
	Assignee string   `json:"assignee"`
	Labels   []string `json:"labels"`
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

type ProjectLink struct {
	DirectoryID int64  `json:"directoryId"`
	ProjectID   int64  `json:"projectId"`
	ProjectName string `json:"projectName"`
	Path        string `json:"path"`
	Group       string `json:"group"`
	State       string `json:"state"`
	Branch      string `json:"branch"`
	BaseBranch  string `json:"baseBranch"`
	PushTarget  string `json:"pushTarget"`
}

type LogEntry struct {
	ID        int64  `json:"id"`
	Kind      string `json:"kind"`
	Text      string `json:"text"`
	CreatedAt string `json:"createdAt"`
}

type Workspace struct {
	Versions        []Version     `json:"versions"`
	Requirements    []Requirement `json:"requirements"`
	Projects        []Project     `json:"projects"`
	LastVersionID   int64         `json:"lastVersionId"`
	ProjectGrouping bool          `json:"projectGrouping"`
	VersionSortMode string        `json:"versionSortMode"`
}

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
