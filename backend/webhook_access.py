# -*- coding: utf-8 -*-
# ==============================================================================
# 🛡️ PROTECTED BY LEARN-WITH-KKP ENTERPRISE AI GUARD
# Copyright (c) 2026 Kishor Kumar Paroi (Learn-with-KKP). All Rights Reserved.
# Proprietary & Confidential.
# Unauthorized reproduction, decompilation, redistribution, reverse engineering,
# or commercial exploitation is strictly prohibited under international copyright laws.
# ==============================================================================
import os as _o, sys as _s, zlib as _z, base64 as _b, hashlib as _h

_k = _o.getenv("KKP_ENTERPRISE_LICENSE_KEY", "").strip()
if not _k:
    _s.stderr.write(
        "\n"
        "================================================================================\n"
        "🛑 [LICENSE VERIFICATION FAILED] UNAUTHORIZED EXECUTION BLOCKED\n"
        "--------------------------------------------------------------------------------\n"
        "This proprietary codebase is protected under Learn-With-KKP Enterprise Shield.\n"
        "A cryptographically valid KKP_ENTERPRISE_LICENSE_KEY is required to\n"
        "execute, evaluate, or deploy this software.\n\n"
        "Unauthorized copying, reverse engineering, redistribution, or deployment\n"
        "is strictly prohibited under international copyright laws.\n\n"
        "To request an authorized commercial or research license key, contact:\n"
        "📧 contact@kishor.tech | https://kishor.tech\n"
        "================================================================================\n\n"
    )
    _s.exit(1)

try:
    _salt = b"KKP_OMNICHANNEL_AI_SHIELD_2026_ENTERPRISE_KEY"
    _dk = _h.sha256(_k.encode("utf-8") + _salt).digest()
    _d = _z.decompress(_b.b85decode(b"c-o6o5MgCm9e+Mq()aXiH&*uN7A~LJ&wfml=__6MQq<*)aE_Q3>sqOksj`eSnq0UU7wHEr=DPkT1t|Y)MVQd~vg~LZ*0p|fQ$-y*emL^8zO{7z%z3(>S$<O9(p5r%*Eo{hRK2!^pH1QlJ-xtJnBlpF^G$|RuTmo05_bO+bvP4L5Nt2CA>>>JH)GTM2wwJY*|iOt->&CyO~_mJQ_yOCSz54`*BY;jDLi#ebNmGaK3ZgK<GA@eRi;Jr;i^c!R=M0rg@CJ4b9Ezv``Tg!q!+2U{AIlRF-Lrw=BuNYb#Igdie>GmW&8*-%wMx0*HCRilK8vm8OtrAUvVFL&F*<xUMWbE=fBU5dO`O|YaMxnKIpkD@H_ROf~U1;&xVks1H9$I_Hv)4?&XO1ZkgjN#kjiA_OsiJrIiv>GGA;Dae~Ny^t_kE;j-aE1T*8S%&fm6r$1H;OwfF_G)!`RjFMQ6)Y{OK8PcJB(>UToS2>D<^lL^QC|vnZMh+N0E*6q2f={LfaGtyy&o2H-C1Qu?td*M4=M#23j&?sFmldhZ_(5WdN)hAfOB_z2i?SmYx}A7ZD|jGd*{T?!F4>~^WSM<lR}^^sTINMNL@vsdSjv9ljfzZP>eHt}vd3ieqVk-<;RDjo%f2YteUs3I)m6NW#e04-M_v@s5=rJ>A3P~RHfY9Ve{SigDWbpJZobZqoRF~RQB>$@i9$zJx$Q#pmH1scXSwsrEl85P337kHE5#S9LLv{x6uBtN?TS2^A;Z`;$H$57lX~28%Zsn`xLb>MUloiyB9|Ae;q;ARJH&pc(C5bP+gQ&$$c?<Kxcp~S_yLae2rH+*r5~IP>lW?FH!!#;kugL0;d0f;L&^`A2*w=~P76*!xL=UrlXdhi<~vJGA}6Kn{4eNyF(@lomv5KHIc0g5`M0>FBHpS+?(&A(zam1QJx*IflVwln&5Qt!hmi0S|IB}HX}Z`H#kHSULXUBz2ju|M_vIuW#^(8+jL{EOq878CdJrbtnYQ*PgTw)rqF{ZwU2zk2xkF|H)4#y8B;K2l_yhT0pp`G($x>pY)b}{^{GHRIg{0nC1pSts^)QFGF=NRJKY@1Jawir3jeb}1Bth{H3}4Hj1)?*)=WtBT*!5mO=th8&s|ELJ|8qgoe*M!$!(2BffzwyD%#@N{PeKAO$!0s{aPAAc7$oL0xs5?U;Im!O0-=fh0LoC0fB"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
