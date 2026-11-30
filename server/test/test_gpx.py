import io
import unittest
from xml.parsers.expat import ExpatError
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src" / "utils"))
from gpx import parse


def read(body):
    return parse(io.BytesIO(body.encode()))


class TrackImportTests(unittest.TestCase):
    def test_namespace_multiple_tracks_segments_and_route(self):
        points = '<trkpt lat="47" lon="12"/><trkpt lat="48" lon="13"/>'
        segment = f"<trkseg>{points}</trkseg>"
        track = f"<trk>{segment}{segment}</trk>"
        route = '<rte><rtept lat="45" lon="11"/><rtept lat="46" lon="12"/></rte>'
        lines = read(f'<gpx xmlns="http://www.topografix.com/GPX/1/1">{track}{track}{route}</gpx>')
        self.assertIsNone(lines["lastPointTime"])
        self.assertEqual(lines["segments"], [[[12, 47], [13, 48]]] * 4 + [[[11, 45], [12, 46]]])

    def test_final_recorded_time_across_midnight(self):
        points = "".join(f'<trkpt lat="47" lon="12"><time>{stamp}</time></trkpt>'
                         for stamp in ("2026-10-31T23:59:00+01:00", "2026-11-01T00:02:00+01:00", "invalid"))
        result = read(f'<gpx><trk><trkseg>{points}</trkseg></trk><metadata><time>2030-01-01T12:00:00Z</time></metadata></gpx>')
        self.assertEqual(result["lastPointTime"], "2026-11-01T00:02:00.000+01:00")

    def test_invalid_inputs(self):
        for body in [
            "<gpx><wpt/></gpx>",
            "<gpx>",
            "<html/>",
            '<!DOCTYPE gpx><gpx/>',
            '<gpx><trk><trkseg><trkpt lat="NaN" lon="1"/></trkseg></trk></gpx>',
            '<gpx><rte><rtept lat="91" lon="1"/></rte></gpx>',
            '<gpx><extensions><rte><rtept lat="1" lon="1"/><rtept lat="2" lon="2"/></rte></extensions></gpx>',
        ]:
            with self.subTest(body=body), self.assertRaises((ValueError, ExpatError)):
                read(body)

    def test_point_limit(self):
        with self.assertRaisesRegex(ValueError, "100000"):
            read('<gpx><rte>' + '<rtept lat="1" lon="1"/>' * 100001 + '</rte></gpx>')


if __name__ == "__main__":
    unittest.main()
