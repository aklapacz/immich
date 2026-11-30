# The server invokes this helper on a newly created, exclusively owned staging file.
import hashlib
import json
import os
from pathlib import Path
import sys
import secrets

from datetime import datetime, timezone
from xml.dom import minidom
from xml.parsers import expat

RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#"
NS = "urn:immich:metadata:migration:1"

def record_birth(data, ns):
    def reject_doctype(*args):
        raise ValueError("DOCTYPE is unsupported in XMP")
    if data:
        parser = expat.ParserCreate()
        parser.StartDoctypeDeclHandler = reject_doctype
        parser.Parse(data, True)
    doc = minidom.parseString(data or b'<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""/></rdf:RDF></x:xmpmeta>')
    descriptions = doc.getElementsByTagNameNS(RDF, "Description")
    if not descriptions:
        raise ValueError("Invalid XMP: RDF description missing")
    for desc in descriptions:
        if desc.hasAttributeNS(NS, "OriginalFileCreationDate"):
            return data
    desc = descriptions[0]
    prefix = "immichMigration"
    while desc.hasAttribute("xmlns:" + prefix) and desc.getAttribute("xmlns:" + prefix) != NS:
        prefix += "_"
    seconds, nanos = divmod(int(ns), 1000000000)
    stamp = datetime.fromtimestamp(seconds, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S") + f".{nanos:09d}Z"
    desc.setAttribute("xmlns:" + prefix, NS)
    desc.setAttributeNS(NS, prefix + ":OriginalFileCreationDate", stamp)
    result = doc.toxml(encoding="utf-8")
    check = minidom.parseString(result).getElementsByTagNameNS(RDF, "Description")[0]
    if check.getAttributeNS(NS, "OriginalFileCreationDate") != stamp:
        raise ValueError("XMP verification failed")
    return result

def restore_birth(target, birth_ns, dst):
    import smbclient
    from smbprotocol.file_info import FileBasicInformation
    from smbprotocol.open import FilePipePrinterAccessMask
    config = json.loads(Path(os.environ["IMMICH_MIGRATION_SMB_CONFIG"]).read_text())
    target = Path(target).resolve(strict=True)
    roots = [(Path(row["mount"]).resolve(strict=True), row["unc"]) for row in config["roots"]]
    matches = [(root, unc) for root, unc in roots if target.is_relative_to(root)]
    if not matches:
        raise ValueError("Destination has no configured SMB mapping")
    root, unc = max(matches, key=lambda pair: len(pair[0].parts))
    remote = unc.rstrip("\\") + "\\" + "\\".join(target.relative_to(root).parts)
    server = remote.lstrip("\\").split("\\")[0]
    smbclient.register_session(server, username=config["username"], password=config["password"])

    marker = secrets.token_bytes(32)
    dst.write(marker)
    dst.flush()
    with smbclient.open_file(remote, mode="rb") as probe:
        if probe.read(33) != marker:
            raise ValueError("SMB mapping does not identify the staging file")
    dst.seek(0)
    dst.truncate()
    # Set and query creation time using raw NT ticks (100 ns, epoch 1601).
    from smbclient._io import SMBFileTransaction, set_info, query_info
    ticks, remainder = divmod(int(birth_ns), 100)
    if remainder:
        raise ValueError("Original creation time exceeds SMB timestamp precision")
    ticks += 116444736000000000
    with smbclient.open_file(remote, mode="rb", buffering=0,
            desired_access=FilePipePrinterAccessMask.FILE_READ_ATTRIBUTES |
                           FilePipePrinterAccessMask.FILE_WRITE_ATTRIBUTES) as smb:
        basic = FileBasicInformation()
        basic["creation_time"] = ticks
        with SMBFileTransaction(smb) as tx:
            set_info(tx, basic)
        with SMBFileTransaction(smb) as tx:
            query_info(tx, FileBasicInformation)
        actual = int.from_bytes(tx.results[0]["creation_time"].pack(), "little")
        if actual != ticks:
            raise ValueError("SMB creation time verification failed")


def digest(stream):
    result = hashlib.sha256()
    while block := stream.read(1024 * 1024):
        result.update(block)
    return result.digest()

def main():
    source, target, birth_ns, *patch = sys.argv[1:]
    if source == "":
        Path(target).write_bytes(record_birth(b"", patch[0]))
        sys.exit(0)

    flags = os.O_NOFOLLOW | os.O_NOATIME
    with os.fdopen(os.open(source, os.O_RDONLY | flags), "rb") as src, os.fdopen(
        os.open(target, os.O_RDWR | flags), "r+b"
    ) as dst:
        if os.environ.get("IMMICH_MIGRATION_SMB_CONFIG"):
            try:
                restore_birth(target, birth_ns, dst)
            except Exception:
                # Only birth time may fall back to XMP. Verify all other attributes below.
                pass
            dst.seek(0)
            dst.truncate()
        original = os.fstat(src.fileno())
        checksum = hashlib.sha256()
        while block := src.read(1024 * 1024):
            checksum.update(block)
            dst.write(block)
        dst.flush()
        os.fsync(dst.fileno())
        dst.seek(0)
        if digest(dst) != checksum.digest():
            raise ValueError("Copied file failed SHA-256 verification")

        if patch:
            dst.seek(0)
            updated = record_birth(dst.read(), patch[0])
            dst.seek(0)
            dst.write(updated)
            dst.truncate()
            dst.flush()
            dst.seek(0)
            if dst.read() != updated:
                raise ValueError("XMP write verification failed")
        a, b = src.fileno(), dst.fileno()
        os.fchown(b, original.st_uid, original.st_gid)
        os.fchmod(b, original.st_mode & 0o7777)
        def attrs(fd):
            return {k: os.getxattr(fd, k) for k in os.listxattr(fd)}
        expected = attrs(a)
        # Samba may store the creation timestamp in its own DOS attributes.
        # A mismatch must stop the operation, including unsupported ACLs.
        for key in attrs(b).keys() - expected.keys():
            os.removexattr(b, key)
        for key, value in expected.items():
            os.setxattr(b, key, value)
        os.utime(b, ns=(original.st_atime_ns, original.st_mtime_ns))
        os.fsync(b)
        if attrs(b) != expected:
            raise ValueError("Extended attributes or ACLs differ")


if __name__ == "__main__":
    main()
