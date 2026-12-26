package model

type Version struct {
	OwnerID     int64  `json:"ownerId,omitempty"`
	Revision    int64  `json:"revision,omitempty"`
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

type VersionPlacement struct {
	ID    int64  `json:"id"`
	State string `json:"state"`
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
	BusinessLineID  int64  `json:"businessLineId,omitempty"`
	AssigneeActorID int64  `json:"assigneeActorId,omitempty"`
	EngineerID      int64  `json:"engineerId,omitempty"`
	ProductActorID   int64  `json:"productActorId,omitempty"`
	PlannedDate      string `json:"plannedDate,omitempty"`
	PlannedStartTime string `json:"plannedStartTime,omitempty"`
	PlannedEndTime   string `json:"plannedEndTime,omitempty"`
	Revision         int64  `json:"revision,omitempty"`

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
	SquadID        int64      `json:"squadId"`
	WorkflowID     int64      `json:"workflowId"`
	Background     string     `json:"background"`
	Implementation string     `json:"implementation"`
	Scope          string     `json:"scope"`
	Acceptance     string     `json:"acceptance"`
	BodyDocument   string     `json:"bodyDocument,omitempty"`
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
	BusinessLineID  int64  `json:"businessLineId,omitempty"`
	AssigneeActorID int64  `json:"assigneeActorId,omitempty"`
	EngineerID      int64  `json:"engineerId,omitempty"`
	ProductActorID   int64  `json:"productActorId,omitempty"`
	PlannedDate      string `json:"plannedDate,omitempty"`
	PlannedStartTime string `json:"plannedStartTime,omitempty"`
	PlannedEndTime   string `json:"plannedEndTime,omitempty"`
	Revision         int64  `json:"revision,omitempty"`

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
	SquadID        int64         `json:"squadId"`
	WorkflowID     int64         `json:"workflowId"`
	Background     string        `json:"background"`
	Implementation string        `json:"implementation"`
	Scope          string        `json:"scope"`
	Acceptance     string        `json:"acceptance"`
	BodyDocument   string        `json:"bodyDocument,omitempty"`
	SourceURL      string        `json:"sourceUrl"`
	Projects       []ProjectLink `json:"projects"`
}

type RequirementMetaInput struct {
	Priority   string   `json:"priority"`
	Assignee   string   `json:"assignee"`
	Labels     []string `json:"labels"`
	SquadID    int64    `json:"squadId"`
	WorkflowID int64    `json:"workflowId"`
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
