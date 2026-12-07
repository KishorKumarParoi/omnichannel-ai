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
    _d = _z.decompress(_b.b85decode(b"c-n1MeK^yL9^cNeVQgcz*{l7ub3$IK=X7wLVw-J=p}p8_&90W0EQ+|Hj+fJtI@SwEyU7t<T;fpY9`&H?IGuZFy0T8xL5K2Il$SlBZZ~%vD%Ibg=lk;ce7-L-2eh?mHUEAL5qzQI;0D3qXR-!ZM|lF~G`0C53V9Q+h;WBo7Z!`bq3Y7DCde`z_q<L2nA0Y;VobLt^|;Id&5}2S-HNmj=<+25!XO~JkGT6h%Cdl3_JSa*ONo>CnAUQOcfkck$AFkmdvQApT}E%ReOmZu|IN2j$#&B{@im~+fPH9opOj!a>M8sYQaB_R7J7`nuwr!CCx`*W|2(GXK8i}c9X)K!&F{6v{b{8|fn)1~FAoiD42!h&I-5Gf@JZBl!a^jM{nAcv9_<NquIC=Pzdm7<CQPCPJjAPf{A>qX{<_ZjCzI4~-Ct?h-sRNi)l72!R#>{}n#|pkbZ>c8lfs4C8)sn<7GCyBdcw>3!y)<QmXHjbdtTBjSAX!yc^F+#78_E5=o^a0s~l&lg&8_~z~2*ho%j1LIQwvB1Oz$~$1XMRo7!!qO{jWB3cCS|69WPDoMHvWi2Fmp<7>nQ?5%+`tK9gCe+Y?nQUIgmGz)GYLNoJk+t9=GUZN|uz0*$CCz38q;3D)PfWQ%2C+SpJa#astR?sqc*=2C|lQd*LwdtjuOlPMIRYI$U?Fv|sS}(yMXFRdZXw6VMF)MN8pCWISF@L=I55{=1sJ#v5OMT*oy@2i+Jcuu#R?VYAbEUh)u4V?jK10M)f4u{0HtWVSnBE?WCab8WFZljCN<7aMH;p?5HFX)B4}{v5ZSk+L>loPc>FM}uuTi+Wr1Wq{%O+59EQ(&z3k%*>=E*2!-6&^c)QXu*K2jxhK*w*cjp$1i1!iYSED6KW*z3^W9z|K^DQYVCp*kE8?ns&u>vxhlC(f|I$g;H&&4}KCG;vnq*f_@MzmiTfy|gvoJsdKqH|js@#eJ;Qlsk#F)Uj$iS+`|0QyI1p(6=AWJyw|Hi=OcGZ9wZP`9Nz@<pM~MLxo|K0SowIR}t@Ujua|ri4$J4>l{c2S|iU7lXzNLgwHY#K3dE&A&$6->miz}PB?X9%cNOc4rPzX8PXJSC!PdpSn@v(Yhbm_MG>-gmX45^ebOx$SCg8cdl`<9qD(djJpf1=ZMp{1B-g?lhrvwk+xnb5Jt*eS_&@uv8iKO5)?&1$ZCyl3h=|y&w*Zr#0{jN%<z;@0`T=2p^#VtK0M67EvFM-OBJV8p`frb~YdJ4V_thf4lHXTV2*bc<+$i<t-H+rXRl>!|9mozFfb48mFKMTWII1Jy_v#~&U8adV1-@4BhZ4`pDUuSTWq{bgeegI6SKvDK2+#Z`<xPIDPQMk7Doe*sN;D%;*dsADlX#w1y4g}Gxx0)n=_9=MiRMQq|9<M#dBXM^<hXDexdNZ%Awmx7m-P$IKJgAe3=O{Uj{nIP2A64_(7P^J{j*2%_!hQN-zNO63@qc=Nk41i>;~*piKfl>i<Z!{ziiq!`Z+fPw{h6xo%&1s(uoE88;AJxo8~Dz)|>u~_>>!?0^MEi0#`@Y&VxcbY#f&Szn4s479D{FY#!Z^Sc>kMqly1@;OgXhdXMd1N{W0XUIa0l_FK$9r?mPusiN9DLT3;2VOiEN?!=4y)deuH{Uc9iBj~5v81r1&g-I(56(WTx52)exrIHA`LO(G0VjTV{OE;Y^K1V$=j2DzF>02Aoae%bF#CYGVkFNOBs;qp5lIF00bcoy8lvB_ZezD9-XvcsHLz~z<4ie<P@h3dwyE76D@hOctE!Dh+yrZv@Q!8joB|*CMyjA`$;yJK%mJ??fUlNbxW}gc36(3!V8}~N?u)oM@i-&U#pOg3om&NXHf$C=El)oGQ1Bs!6?-j45G#l?bDX2&v4mFu`V^*>r%tfKK$>%5ejN9<Ua2lcs{~rY<_}F)nz_9QA-pdc5-Ej@vdl@KS<9+h*?x7@pLwnM(!{;(5w_??NOMiW{f4@{M@ta%1>6>le`j4L8Ag*V1P8>pM<xK`Wufuj7od#_*@()QaYuV%K(2Z6U(&ltQ&h39`UD0PTztU2qIt8;M&N^b7Y&xFr3oA{$G=xoRw~H2e(l7FE$6)y-od;b!e>I8B@fz0#Z2I26sDjVzG2chGMO+HZ+-4u7IRiG<kK?x>`o|A3p1jq6c|SGBSzy6)fYHS2eJm%clSf{F=vq<&dDVQb_#>(37Cl)05AWlj4|ebHsg>p2Sf4QE#>Ia$9;K4kOqww?P=~*Hk*^3k6`%N)6tUr9SK~sb*Yq3z!)fXd<0j&l*y!N(90R^2kU&>wOM^Wo){3qmx*r<n%dzwsO4enU5*&{;e6U}O{w@A@jde8J3sJ*;JD)3fJGJTspRPqDiUIpZ(3OwGkIkbPcWssaPRv@#Z(otV$}0~4(rnh5QDJwoX4U+z@H@qZgGXr$gG4jB*GeUCoVVMWCxCsZ4@)zY22w|kO%UiR%5DY#Uf|tvwP0$p*>JPbUBX72{yCv#R?5HyuD9xA`WpL_Q?z?(horolHYq%SJc}=MMKe{uZ?gbRIFJn@O&f>W!ppnACS%;49c#Vuc*e6Y5<lekwtvpOR4blJA7w=t_4^pUSf76QoD@o!-L?IqP5=0w(63{!4N>e@`JWkt0Zq}cmFQcuhlqz|OaFx*<L_uPEz~QC+kalx=VkEH|4`IFM)`J0on@ZnI(okUy5y!S;Yj>cG&ToucOVL0z-*i+&~v5yFb7IwMrQ_=*V+cG^#AUC`#;COMmh"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
