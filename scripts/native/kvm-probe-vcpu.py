#!/usr/bin/env python3
# Command Hub — native VM tier: live KVM probe (child process).
# Copyright 2026 Singular/ty Defense Solutions, LLC (Christian Wilford / s3v3n)
# SPDX-License-Identifier: Apache-2.0
#
# Performs the real ioctl sequence a hypervisor needs and runs a 1-instruction
# guest:  open /dev/kvm -> KVM_GET_API_VERSION -> KVM_CREATE_VM ->
# KVM_SET_USER_MEMORY_REGION (64 KiB at the x86 reset vector) ->
# KVM_CREATE_VCPU -> mmap kvm_run -> KVM_RUN -> expect KVM_EXIT_HLT.
#
# Prints one line per stage ("STAGE <name> OK|FAIL <detail>") and exits 0 only
# if the guest actually executed HLT. Intended to be run by kvm-probe.sh inside
# a timeout, because on a host with broken nested VMX the KVM_CREATE_VCPU ioctl
# can oops the host kernel and leave this process stuck.
import ctypes, fcntl, mmap, os, struct, sys

KVM_GET_API_VERSION = 0xAE00
KVM_CREATE_VM = 0xAE01
KVM_GET_VCPU_MMAP_SIZE = 0xAE04
KVM_CREATE_VCPU = 0xAE41
KVM_SET_USER_MEMORY_REGION = 0x4020AE46
KVM_RUN = 0xAE80
KVM_EXIT_HLT = 5
MEM_SIZE = 0x10000
GUEST_PHYS = 0xFFFF0000  # reset vector 0xFFFFFFF0 lands at offset 0xFFF0

def stage(name, ok, detail=""):
    print(f"STAGE {name} {'OK' if ok else 'FAIL'} {detail}".rstrip(), flush=True)
    if not ok:
        sys.exit(1)

try:
    kvm = os.open("/dev/kvm", os.O_RDWR | os.O_CLOEXEC)
except OSError as e:
    stage("open_dev_kvm", False, f"{e.strerror} (errno {e.errno})")
stage("open_dev_kvm", True)

api = fcntl.ioctl(kvm, KVM_GET_API_VERSION, 0)
stage("api_version", api == 12, f"api={api}")

try:
    vm = fcntl.ioctl(kvm, KVM_CREATE_VM, 0)
except OSError as e:
    stage("create_vm", False, f"{e.strerror} (errno {e.errno})")
stage("create_vm", True, f"fd={vm}")

mem = mmap.mmap(-1, MEM_SIZE, flags=mmap.MAP_PRIVATE | mmap.MAP_ANONYMOUS,
                prot=mmap.PROT_READ | mmap.PROT_WRITE)
mem[0xFFF0] = 0xF4  # HLT at the reset vector
addr = ctypes.addressof(ctypes.c_char.from_buffer(mem))
region = struct.pack("<IIQQQ", 0, 0, GUEST_PHYS, MEM_SIZE, addr)
try:
    fcntl.ioctl(vm, KVM_SET_USER_MEMORY_REGION, region)
except OSError as e:
    stage("set_memory_region", False, f"{e.strerror} (errno {e.errno})")
stage("set_memory_region", True)

print("STAGE create_vcpu ATTEMPT (host kernel BUG here = broken nested VMX)", flush=True)
try:
    vcpu = fcntl.ioctl(vm, KVM_CREATE_VCPU, 0)
except OSError as e:
    stage("create_vcpu", False, f"{e.strerror} (errno {e.errno})")
stage("create_vcpu", True, f"fd={vcpu}")

run_size = fcntl.ioctl(kvm, KVM_GET_VCPU_MMAP_SIZE, 0)
run = mmap.mmap(vcpu, run_size, flags=mmap.MAP_SHARED,
                prot=mmap.PROT_READ | mmap.PROT_WRITE)
try:
    fcntl.ioctl(vcpu, KVM_RUN, 0)
except OSError as e:
    stage("kvm_run", False, f"{e.strerror} (errno {e.errno})")
exit_reason = struct.unpack_from("<I", run, 8)[0]
stage("guest_hlt", exit_reason == KVM_EXIT_HLT, f"exit_reason={exit_reason}")
print("RESULT PASS: guest executed HLT under KVM", flush=True)
