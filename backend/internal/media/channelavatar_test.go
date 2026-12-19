package media_test

import (
	"context"
	"testing"

	"lighthouse/internal/media"
)

func TestChannelAvatarsAreCachedAndFailSoft(t *testing.T) {
	p, w := newProbes(map[string]webReply{
		"https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv": {status: 200, body: `<meta property="og:image" content="https://yt3.ggpht.com/a=s900-c-k">`},
	})
	a := &media.ChannelAvatars{Probes: p}
	ctx := context.Background()
	for i := 0; i < 2; i++ {
		if got := a.Avatar(ctx, "UCabcdefghijklmnopqrstuv"); got != "https://yt3.ggpht.com/a=s240-c-k" {
			t.Fatalf("got %q", got)
		}
	}
	if len(w.asked) != 1 {
		t.Fatalf("asked %d times, want 1", len(w.asked))
	}
	if got := a.Avatar(ctx, "not-an-id"); got != "" {
		t.Fatalf("bad id: %q", got)
	}
}
