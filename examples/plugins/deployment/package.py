"""用已发布镜像的固定摘要生成可导入插件包。"""
import argparse
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("--image", required=True)
parser.add_argument("--output", required=True)
args = parser.parse_args()
if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]*@sha256:[a-f0-9]{64}", args.image):
    parser.error("--image 必须包含镜像的 SHA-256 摘要")
manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
manifest["image"] = args.image
# 固定条目元数据，避免同版本仅因打包时间不同而触发包冲突。
with ZipFile(args.output, "x") as archive:
    archive.writestr(ZipInfo("manifest.json"), json.dumps(manifest, ensure_ascii=False), ZIP_DEFLATED)
    archive.writestr(ZipInfo(manifest["frontend"]), (root / manifest["frontend"]).read_bytes(), ZIP_DEFLATED)
