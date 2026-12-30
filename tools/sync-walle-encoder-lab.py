"""Copy the canonical diagnostics package into a local robotics checkout."""
import argparse
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("robotics", type=Path)
parser.add_argument("--check", action="store_true")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
source = root / "walle-encoder-lab"
if not args.robotics.is_dir():
    parser.error("Robotics checkout must be an existing directory.")
destination = args.robotics / "tools" / "walle-encoder-lab"
expected = {
    path.relative_to(source): path.read_bytes()
    for path in sorted(source.rglob("*"))
    if path.is_file() and not any(part.startswith(".") for part in path.relative_to(source).parts)
}
assignment = "https://khaledbaniodeh.github.io/encs4380-dynamics-t19/"
for page in map(Path, ["index.html", "m4.html", "m5/index.html", "m6/index.html", "m6/guide.html", "m7/index.html"]):
    expected[page] = (
        expected[page].decode()
        .replace("../css/my-system.css", "my-system.css")
        .replace("../../index.html", assignment)
        .replace("../index.html", assignment)
        .replace("../my-system.html", assignment + "my-system.html")
        .encode()
    )
expected[Path("my-system.css")] = (root / "css" / "my-system.css").read_bytes()
mismatches = []
for relative, content in expected.items():
    target = destination / relative
    if args.check:
        if not target.is_file() or target.read_bytes() != content:
            mismatches.append(str(relative))
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
if mismatches:
    parser.exit(1, "WALL.E snapshot differs: " + ", ".join(mismatches) + "\n")
print("Verified" if args.check else "Copied", len(expected), "WALL.E lab files")
