"""使用已推送 OCI 镜像的固定摘要生成可导入示例包。"""
import argparse
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

parser = argparse.ArgumentParser()
parser.add_argument("--image", required=True)
parser.add_argument("--output", required=True)
args = parser.parse_args()
if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]*@sha256:[a-f0-9]{64}", args.image):
    parser.error("--image 必须包含已发布镜像的 SHA-256 摘要")
manifest = {
    "id": "example-echo", "name": "回声示例", "version": "1.0.0", "protocolVersion": 1,
    "image": args.image, "capabilities": ["echo"], "permissions": ["echo"], "dependencies": [],
    "configSchema": {"type": "object", "additionalProperties": False},
    "actions": [{"id": "echo", "title": "回声", "controlId": "plugin.example-echo.echo", "permission": "echo", "inputSchema": {"type": "object", "required": ["message"], "properties": {"message": {"type": "string", "maxLength": 200}}, "additionalProperties": False}}],
    "frontend": "ui/index.html", "reversible": True,
}
with ZipFile(args.output, "x", ZIP_DEFLATED) as archive:
    archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False))
    archive.write(Path(__file__).parent / "ui/index.html", "ui/index.html")
