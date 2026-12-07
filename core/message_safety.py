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
    _d = _z.decompress(_b.b85decode(b"c-n20c~p~U7RJd0LRPXEvM(g;S{m9j)6%JcgpUAWGs_pU5w<{rL{Shc+9D#MN(T{fK@dePa!Qg4sFZ^XP^kwDlx0w0uqp>+A28B!nHga~?5XEW|Gww<y!YPczK_O*h;?WPA3or;<$R^a5nSLZngt_s+ZBhhEDLx|zjLxOk<t>;sYij<{7@&x*vI7Sh<i19^obocb9P|6Iztjjy&X54D}#3RarKPF&*c{g<+J;;ju@Js!T_U_ZnL}N6|gr)E;Uw0VDM8sS*>H^_<m9`=hiEVx|{WZz=vXvuhKe;3i8x^yJw!jC1k%1nq>|vY?oqIc?!>=Q8<{$M2ro<`QWoO_B^)K@=0)K!1I1*=3|Z`HW9Z-F7S|{n}!Kd%H?GEVrahELw0sg>l-iD-#pdZ0%c>mQ@fO#tgF0Z^;&)WC(!BV4^CcEW6yhPf)YRdHMPu5vajf|IMAtHC;X4Xcp;m6JFd0Xo4U-^gzS{&<4*80;bXO_AN{$*NuTHbtPR-Qwt4y$o^^LahQJ-xLg?kW1>fl*z=^+Z1nP<X|N6?IAmQd5T-J@#2|1`HSyz&Xey7Jdz{8Zr8u`l`tJ3#c*ty<6oG-m0`s>ylN?B&>Q<(HYaIS)jEubCSiViD04HpWVz2rYYtu5JzgPAwp(E06Hf3`3GiJeuC3@fgTfI{Zn6jz*onfwxUB)j1S47|Hxw<KW03)-V322kE3#Xz3>!LI;~HQtK0tl8K2RsS+I0Vs3)&mY^1&Qxlkkg0Ta6MI#kc3f*7x5M3K?i3sB>tY}4k>bIl5k#no4B8B(C92I0(&7;pT)BFuBneR;+oL4{ck++{<htFMYUqQpY~<mDmPI&dh3f!cngz6K8Nlh2K}6iLAHM<BZ_7p*cYV7g4ef?+6Z&DV%Bm8Wafhn}_Kas95w+~jCob;!u48$gyT(6@(<1&_mR#j4hu%0B1%*we^Q)od|4l_7=iGV?5p}5(6<pSBMVF5=aK0iG22QwzEIE!&rlOB#Pd|m>?lbqRyzNc2?!8R$`N~i<%$(*wVtDu@Ls6DiyF!uvo3%s1gS?C$&PLO%2h}+B#Z<(S{m^Vm@GNJ#PO7=*lo9I!t%)D;34xqD8w8<Eekf@qjF@z!<A(1hnZh=y%U&esETz;34U`o^B1z+Z;_HaPG0xWi=ezn~aN3+ZyWVN!r8m1IYkGzu8d9gr4fge6eFkD!>FG#5V<Me@3p+Zyow0U5N=XM?Cvv4+COk@^N`4$b#DmpvkuBz}e+l1C(nH%QaT-^uDSUN5%0pEulFAks(n30B_M{!mw9M1h?b1!8jSd#t{iN0ZTPfhvY$;ot2*1o75d9c!?C{U9eHfcU;Z>&CfKRqvYteng=})6C0TpIX<gx7+meqtKnoT5k^on>O7mY11RH7W}l7u6I@)~bkA*ZV2tv@MPZp9a`Tv0$#UIa33-Yw*|<KTQ2qrmHVo)l+Pb4doFCBADfGRAsYNyZ&cCoc&e&F)teC)}K2;JOLieGYCXh@)CkNPb}y?vMGKs=ue<Ly8Kc_+b}4WVH@`rX8q~-OU%{SVP!7fIICarHrFs^>so5;nhk0OKbfp+Bg^HrIHRpYP=W96knE$-g2f;<;-~D%C?1{u60@W_nrPq*l-R;VjTDqXEzl@e#h&-uahB*BrYVbgNZhnEaw-UjYQ$c1I06jb^UcdF_!Dpq<NUbggh8PA|Wq62WD3Fy~S-w-%a2Y?aVzAfpCRZ<s*k!3zhVkxAXtTL-<|lK+<QFtKmI~c<@eXI2u2<nvc-ZlHc{YYx^g39w1`NOSd>urqW3Zf{K5Bg*lcvTSw;`5j&MhY;$~XGBxt(KoB0BcMD$f8k#dGR_|*Crv3)K9q<!2fL%WL80$Y$G4v@Nc}o0^8Ty{S;kW*(lxz7*y@9aWbd+N4^aLF+IvYqnu&dxbJtKGRzF?+Z{=fIX&Ie#kF}=z1>@#0S>A{QZ^BEwAw9U)X)DGMi5(LEp_I{cPS<Byd^_K?B$*jwDF8n?!{Js4PF|>tb?J2Lh?l|8jVDdFyG{oM<;yPGjA12~eM^8cc#Cab1pzBOu<i=~f8;j2TyTpxhS4yL*U;8JZWE7%5aF{2)F0f8yFj})M&+RDv)P4LtLUVMln;d<AKt*zF4tnqX_wq%{f|OT;lBttKuoW@7z`+=EZeEgtU05B-4_h1k!~XzRS^pv"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
