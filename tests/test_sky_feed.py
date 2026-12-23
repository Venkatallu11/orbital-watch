from orbital_watch.sky_feed import candidates, credit_for_observation

HOST = "esawebb.org"
XML = """<rss><channel><item><title>Galaxy NGC 1</title>
<link>https://esawebb.org/images/test/</link>
<pubDate>Fri, 18 Dec 2026 10:00:00 +0100</pubDate>
<enclosure url="https://cdn.esawebb.org/archives/images/screen/test.jpg"/>
</item></channel></rss>"""
HTML = """<div class="credit"><p>NASA &amp; <a href="/">ESA</a></p></div>
<th>Type:</th><td colspan="2"> Observation </td>"""


def test_credit_and_observation_required():
    assert credit_for_observation(HTML) == "NASA & ESA"
    assert not credit_for_observation(HTML.replace("Observation", "Illustration"))
    assert not credit_for_observation(HTML.replace("credit", "missing"))


def test_archive_urls_only():
    assert list(candidates(XML, HOST))[0]["date"] == "2026-12-18T09:00:00+00:00"
    assert not list(candidates(XML.replace("cdn.esawebb.org", "invalid.example"), HOST))
    assert not list(candidates(XML.replace("/images/test/", "/images/../"), HOST))
    assert not list(candidates(XML.replace("Galaxy", "Artist concept"), HOST))
