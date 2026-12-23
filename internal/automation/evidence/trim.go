package evidence

import "sort"

// The 32 KiB evidence core is an upper bound, not a reservation. If the
// remaining node budget is smaller, remove whole optional items, lowest
// priority first. Never cut the current signed requirement or a decision.
func trimOptionalPacket(p *Packet, limit int) {
	if p.Current.Background != "" {
		p.Current.Background = ""
		p.Omitted++
	}
	trimTail(p, &p.History, limit)
	if size(p) > limit {
		p.Omitted += len(p.Differences)
		p.Differences = nil
		trimTail(p, &p.Code, limit)
	}
}
func trimTail[T any](p *Packet, group *[]T, limit int) {
	original := *group
	n := len(original)
	if n == 0 || size(p) <= limit {
		return
	}
	omitted := p.Omitted
	set := func(drop int) { *group = original[:n-drop]; p.Omitted = omitted + drop }
	drop := sort.Search(n, func(drop int) bool { set(drop); return size(p) <= limit })
	set(drop)
}
