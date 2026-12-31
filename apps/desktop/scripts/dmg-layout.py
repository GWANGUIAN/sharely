"""Makes dmg-layout.ds_store: how the window of the .dmg looks. Run it again after changing that.

Finder would write the name and the folders of the person who builds into the file. This does not,
and it needs nobody to be logged in. Needs `pip install ds_store mac_alias`.
"""

import datetime
import pathlib

from ds_store import DSStore
from mac_alias import Alias
from mac_alias.alias import ALIAS_EJECTABLE_DISK, ALIAS_KIND_FILE, TargetInfo, VolumeInfo

VOLUME = "Sharely"
WIDTH, HEIGHT, ICON = 660, 400, 128
PLACES = {"Sharely.app": (180, 190), "Applications": (480, 190)}

when = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
# The flags are those that Finder writes for an HFS+ image.
volume = VolumeInfo(VOLUME, when, b"H+", ALIAS_EJECTABLE_DISK, 0x0D02, b"\0\0")
volume.posix_path = f"/Volumes/{VOLUME}"
target = TargetInfo(ALIAS_KIND_FILE, "background.tiff", 0, 0, when, b"\0\0\0\0", b"\0\0\0\0")
target.folder_name = ".background"
target.carbon_path = f"{VOLUME}:.background:background.tiff"
target.posix_path = "/.background/background.tiff"

out = pathlib.Path(__file__).with_name("dmg-layout.ds_store")
out.unlink(missing_ok=True)
with DSStore.open(str(out), "w+") as store:
    store["."]["vSrn"] = ("long", 1)
    store["."]["bwsp"] = {
        "ShowStatusBar": False,
        "ShowToolbar": False,
        "ShowTabView": False,
        "ShowSidebar": False,
        "ContainerShowSidebar": False,
        "WindowBounds": f"{{{{200, 200}}, {{{WIDTH}, {HEIGHT}}}}}",
    }
    store["."]["icvp"] = {
        "viewOptionsVersion": 1,
        "backgroundType": 2,
        "backgroundImageAlias": Alias(volume=volume, target=target).to_bytes(),
        "backgroundColorRed": 1.0,
        "backgroundColorGreen": 1.0,
        "backgroundColorBlue": 1.0,
        "arrangeBy": "none",
        "gridOffsetX": 0.0,
        "gridOffsetY": 0.0,
        "gridSpacing": 100.0,
        "iconSize": float(ICON),
        "textSize": 16.0,
        "labelOnBottom": True,
        "showIconPreview": True,
        "showItemInfo": False,
    }
    for name, place in PLACES.items():
        store[name]["Iloc"] = place
print(out)
