#!/usr/bin/env python3
"""smoke-fixtures.py - A tiny local site for scripts/smoke.sh: an RSS feed with three stories and their article
pages, and a podcast feed with three audio enclosures. Standard library only, so the smoke needs nothing installed.
Usage: smoke-fixtures.py PORT   (listens on 127.0.0.1; the server under test needs ALLOW_PRIVATE_NETWORK_FEEDS=true)
"""
import http.server, sys
PORT=int(sys.argv[1])
def art(n):
    return ("<html><head><title>Article %d</title></head><body><nav>menu</nav><article><h1>Article %d</h1>"%(n,n)+"".join("<p>Paragraph %d of article %d about lighthouses and zebrafish. Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor.</p>"%(i,n) for i in range(12))+"</article></body></html>")
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        p=s.path.split('?')[0]; b=None; ct='text/html'
        base="http://127.0.0.1:%d"%PORT
        if p=='/rss.xml':
            ct='application/rss+xml'
            items="".join("<item><title>Story %d zebrafish</title><link>%s/a%d.html</link><guid>%s/a%d.html</guid><pubDate>Mon, 0%d Nov 2026 10:00:00 GMT</pubDate><description>Teaser %d</description></item>"%(i,base,i,base,i,i,i) for i in (1,2,3))
            b='<?xml version="1.0"?><rss version="2.0"><channel><title>Fixture Blog</title><link>%s/</link><description>d</description>%s</channel></rss>'%(base,items)
        elif p=='/podcast.xml':
            ct='application/rss+xml'
            items="".join("<item><title>Episode %d</title><guid>ep%d</guid><link>%s/ep%d.html</link><pubDate>Mon, 0%d Nov 2026 10:00:00 GMT</pubDate><description>Ep %d</description><enclosure url=\"%s/audio/ep%d.mp3\" length=\"1000\" type=\"audio/mpeg\"/><itunes:duration>12:00</itunes:duration></item>"%(i,i,base,i,i,i,base,i) for i in (1,2,3))
            b='<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>Fixture Cast</title><link>%s/</link><description>d</description><itunes:author>A</itunes:author><itunes:category text="Technology"/>%s</channel></rss>'%(base,items)
        elif p.startswith('/a') and p.endswith('.html'):
            b=art(int(p[2:-5]))
        elif p.startswith('/audio/'):
            ct='audio/mpeg'; b=b'ID3'+b'\0'*1000
        if b is None:
            s.send_response(404); s.end_headers(); return
        if isinstance(b,str): b=b.encode()
        s.send_response(200); s.send_header('Content-Type',ct); s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b)
    def log_message(s,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',PORT),H).serve_forever()
