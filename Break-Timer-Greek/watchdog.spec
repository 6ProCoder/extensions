# -*- mode: python ; coding: utf-8 -*-

a = Analysis(
    ['watchdog_exe/watchdog.pyw'],
    pathex=[],
    binaries=[],
    datas=[],
    hiddenimports=[],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        # Heavy libraries not used
        'matplotlib', 'numpy', 'scipy', 'PIL', 'pandas',
        # Testing/dev
        'unittest', 'doctest', 'test', 'pydoc',
        'distutils', 'setuptools',
        # Networking/IO not used directly
        'email', 'http', 'xml',
        # Optional modules not used
        'sqlite3', 'ssl', 'bz2', 'lzma',
        'asyncio', 'multiprocessing',
        # NOTE: DO NOT exclude: tkinter, tkinter.ttk, tkinter.messagebox,
        #       ctypes, hashlib, json, os, re, subprocess, sys, threading, time
    ],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='watchdog',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['icon.ico'],
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='watchdog',
)
# py -3.12 -m PyInstaller --clean --noconfirm watchdog.spec