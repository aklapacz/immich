"""Read bounded GPX input and emit WGS84 track segments for Immich."""
from datetime import datetime, timezone
import json
import math
import sys
from xml.parsers import expat


def parse(stream):
    parser = expat.ParserCreate(namespace_separator=" ")
    path = []
    lines = []
    segment = None
    namespace = ""
    count = 0
    time_path = ["gpx", "trk", "trkseg", "trkpt", "time"]
    time_text = ""
    last_point_time = None

    def reject(*_):
        raise ValueError("GPX document types are unsupported")

    def start(tag, attrs):
        nonlocal segment, namespace, count
        ns, _, name = tag.rpartition(" ")
        if not path:
            namespace = ns
            if name != "gpx" or ns not in ("", "http://www.topografix.com/GPX/1/0", "http://www.topografix.com/GPX/1/1"):
                raise ValueError("Expected a GPX document")
        path.append(name if ns == namespace else None)
        if len(path) > 64:
            raise ValueError("Excessive XML nesting")
        if path in (["gpx", "trk", "trkseg"], ["gpx", "rte"]):
            segment = []
        if path in (["gpx", "trk", "trkseg", "trkpt"], ["gpx", "rte", "rtept"]):
            lon, lat = float(attrs["lon"]), float(attrs["lat"])
            if not (math.isfinite(lon) and -180 <= lon <= 180 and -90 <= lat <= 90):
                raise ValueError("Invalid GPX coordinates")
            count += 1
            if count > 100000:
                raise ValueError("GPX exceeds 100000 points")
            segment.append([lon, lat])

    def characters(text):
        nonlocal time_text
        if path == time_path and len(time_text) <= 64:
            time_text += text[:65]

    def end(_):
        nonlocal segment, time_text, last_point_time
        if path == time_path:
            value = time_text.strip()
            time_text = ""
            try:
                if "T" in value and len(value) <= 64:
                    stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
                    if stamp.tzinfo is None:
                        stamp = stamp.replace(tzinfo=timezone.utc)
                    last_point_time = stamp.isoformat(timespec="milliseconds")
            except ValueError:
                pass
        if path in (["gpx", "trk", "trkseg"], ["gpx", "rte"]):
            if len(segment) >= 2:
                lines.append(segment)
            segment = None
        path.pop()

    parser.CharacterDataHandler = characters
    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.StartDoctypeDeclHandler = reject
    total = 0
    while chunk := stream.read(65536):
        total += len(chunk)
        if total > 32 * 1024 * 1024:
            raise ValueError("GPX exceeds 32 MiB")
        parser.Parse(chunk, False)
    parser.Parse(b"", True)
    if not lines:
        raise ValueError("GPX contains no drawable track or route")
    return {"segments": lines, "lastPointTime": last_point_time}


if __name__ == "__main__":
    with open(sys.argv[1], "rb") as source:
        json.dump(parse(source), sys.stdout, separators=(",", ":"), allow_nan=False)
