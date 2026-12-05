"""Validate generated build outputs and replace their installed files."""

import hashlib
import os
from pathlib import Path
import shutil
import tempfile


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_artifacts(build_dir, manifest):
    verified = []
    for item in manifest:
        source = build_dir / item["file"]
        expected = item["sha256"]
        if digest(source) != expected:
            raise RuntimeError(f"Artifact checksum mismatch: {source.name}")
        verified.append((source, expected))
    return verified


def install_verified_artifacts(verified, output):
    pending = []
    for source, expected in verified:
        target = output / source.name
        if target.exists():
            if not target.is_file():
                raise RuntimeError(f"Artifact output is not a file: {target.name}")
            if digest(target) == expected:
                continue
            if not os.access(target, os.W_OK):
                raise PermissionError(f"Artifact output is read-only: {target.name}")
        pending.append((source, target))

    output.mkdir(parents=True, exist_ok=True)
    if not pending:
        return
    staging = Path(tempfile.mkdtemp(dir=output, prefix=".artifact-install-"))
    retain_backups = False
    try:
        previous = staging / "previous"
        previous.mkdir()
        for source, _target in pending:
            shutil.copyfile(source, staging / source.name)
        for _source, target in pending:
            if target.exists() or target.is_symlink():
                shutil.copy2(target, previous / target.name, follow_symlinks=False)

        installed = []
        try:
            for source, target in pending:
                (staging / source.name).replace(target)
                installed.append(target)
        except OSError:
            try:
                for target in reversed(installed):
                    backup = previous / target.name
                    if backup.exists() or backup.is_symlink():
                        backup.replace(target)
                    else:
                        target.unlink()
            except OSError as error:
                retain_backups = True
                raise RuntimeError(f"Artifact installation could not be rolled back. Backups remain in {previous}") from error
            raise
    finally:
        if not retain_backups:
            shutil.rmtree(staging)
