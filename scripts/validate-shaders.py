#!/usr/bin/env python3
"""Optional Linux/Mesa native shader compiler smoke; not a WebGL runtime test."""
import ctypes as c
import json
import os
from pathlib import Path
import subprocess

os.environ.setdefault('EGL_PLATFORM', 'surfaceless')
E = c.CDLL('libEGL.so.1')
G = c.CDLL('libGLESv2.so.2')
p, i, u, cp = c.c_void_p, c.c_int, c.c_uint, c.c_char_p


def bind(lib, name, restype, *argtypes):
    f = getattr(lib, name)
    f.restype, f.argtypes = restype, argtypes
    return f


def egl(name, restype, *argtypes):
    return bind(E, 'egl' + name, restype, *argtypes)


def gl(name, restype, *argtypes):
    return bind(G, 'gl' + name, restype, *argtypes)


def check(condition, label):
    if not condition:
        raise RuntimeError(label)


root = Path(__file__).resolve().parent.parent
sources = json.loads(subprocess.check_output(['node', '--input-type=module', '-e',
    "import * as s from './src/shaders.mjs'; console.log(JSON.stringify(s));"], cwd=root))
display = egl('GetDisplay', p, p)(None)
major, minor = i(), i()
check(egl('Initialize', u, p, c.POINTER(i), c.POINTER(i))(display, c.byref(major), c.byref(minor)), 'eglInitialize failed')
ctx = surf = None
try:
    check(egl('BindAPI', u, u)(0x30A0), 'Cannot bind OpenGL ES')
    attrs = (i * 13)(0x3033, 1, 0x3040, 0x40, 0x3024, 8, 0x3023, 8, 0x3022, 8, 0x3025, 24, 0x3038)
    config, count = p(), i()
    check(egl('ChooseConfig', u, p, c.POINTER(i), c.POINTER(p), i, c.POINTER(i))(display, attrs, c.byref(config), 1, c.byref(count)) and count.value, 'No GLES3 pbuffer configuration')
    surf = egl('CreatePbufferSurface', p, p, p, c.POINTER(i))(display, config, (i * 5)(0x3057, 16, 0x3056, 16, 0x3038))
    ctx = egl('CreateContext', p, p, p, p, c.POINTER(i))(display, config, None, (i * 3)(0x3098, 3, 0x3038))
    check(ctx and surf and egl('MakeCurrent', u, p, p, p, p)(display, surf, surf, ctx), 'GLES3 context failed')
    print(gl('GetString', cp, u)(0x1F02).decode())

    def shader(kind, text):
        obj = gl('CreateShader', u, u)(kind)
        src = cp(text.encode())
        gl('ShaderSource', None, u, i, c.POINTER(cp), c.POINTER(i))(obj, 1, c.byref(src), None)
        gl('CompileShader', None, u)(obj)
        status = i()
        gl('GetShaderiv', None, u, u, c.POINTER(i))(obj, 0x8B81, c.byref(status))
        if not status.value:
            log = c.create_string_buffer(8192)
            gl('GetShaderInfoLog', None, u, i, c.POINTER(i), p)(obj, len(log), None, log)
            raise RuntimeError(log.value.decode())
        return obj

    programs = (
        ('scene', sources['sceneVertex'], sources['sceneFragment']),
        ('depth', sources['depthVertex'], sources['depthFragment']),
        ('sky', sources['skyVertex'], sources['skyFragment']),
        ('bright', sources['postVertex'], sources['brightFragment']),
        ('blur', sources['postVertex'], sources['blurFragment']),
        ('composite', sources['postVertex'], sources['compositeFragment']),
    )
    for name, vertex_source, fragment_source in programs:
        vertex, fragment = shader(0x8B31, vertex_source), shader(0x8B30, fragment_source)
        prog = gl('CreateProgram', u)()
        gl('AttachShader', None, u, u)(prog, vertex)
        gl('AttachShader', None, u, u)(prog, fragment)
        gl('LinkProgram', None, u)(prog)
        status = i()
        gl('GetProgramiv', None, u, u, c.POINTER(i))(prog, 0x8B82, c.byref(status))
        if not status.value:
            log = c.create_string_buffer(8192)
            gl('GetProgramInfoLog', None, u, i, c.POINTER(i), p)(prog, len(log), None, log)
            raise RuntimeError(log.value.decode())
        print(f'{name}: compiled and linked')
        gl('DeleteProgram', None, u)(prog)
        gl('DeleteShader', None, u)(vertex)
        gl('DeleteShader', None, u)(fragment)
finally:
    if ctx:
        egl('MakeCurrent', u, p, p, p, p)(display, None, None, None)
        egl('DestroyContext', u, p, p)(display, ctx)
    if surf:
        egl('DestroySurface', u, p, p)(display, surf)
    egl('Terminate', u, p)(display)
