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
    _d = _z.decompress(_b.b85decode(b"c-nndX;_oz5+x?^1wzceC$bf3#6WMo3RV<MJ_1DckeHA_kS#<4C>AVIB3dJ$h*}X)M3h^M4U0=Hasex))rufCsJK)t6hs88Mp{rGh5H2&H+p~1GxN@zIdk3<X-niUs|&dwO@JLM4F|}hi5u!jZT-pEg80Geu+(2Mi4r!gnm&|3_uEp&<9a;s3_V4>X^bKlxVE&AB7ejxz0;$fOvf$8*x+%Z;qNT$&XmCyIBq*VQN)>3C%OWNU=;^epsB--!6UN_V`_S#UF9Qy_cKFD_CVG6U5&AEKHsUL!2XQ)t|MI-Qd(*4svl9MS7>X3)XX|rnG`2D3)OcUbB{a&ZyRO*TbtTAOpvxQ?AJ3LCh*rXtV2pJ00ES#_(#-T2?OISnSr39x|*LPb!M@GPVJGP!vESp>+v%T&LvLfi?(5ul8?PdKPh(&ckV6q#?v2rQkqC7AH-VjT-T(Z!@Gz_D(vXTeOo!i!2G?-t?{`W?<Q1<agAkO$}v4F;u>KMSM5?KZMBm`X}2S|pFQ!6Y(n0=?<lQKXdKr_FIXpm?gG89VHJ*dE<1o=cF&!66LanFcvPX?nWt2F`<(fF4z*fw8Zgxlz>3Z$%9>!mKTyu;h_4xUSF|vcV65+UVV9I5s5l@8@Q>&58Z5hXw(EvaRRbhmmt3rHT6R2Sd=(DVZp9~vDiSHD;dd&<bMsOTk2|OANVg}e1rzi#4hqaEL`=p<_$8IANqMnH#+_x&=I&%Ty-L^_Lkl>*Nsj%vBArrZ+12B?uGwx-ABNS+SA{!bP6Ym;VR82r%O#>qOHA+g$Jy^mYq%bU)_$5KVe_v+^(C;jP9&V%>jEBH+&&b|ELbvl4gt0k)GKZORULRaSi)>;^0CI|n%>`i7A~Etk5Put1DnKG6Ud@d`vMry{9$J?-NRXPx5u8)Gq_s9TB<XqN^vDK7=E@fX3=M@#LvrJU$#Zetpax+m0)usojqR7CxMj|g9ur#Q)C^o{niHNSL<rVq5f==6>LORTt@;!Sg;j|1}Z)RU&6YLYDy7%=+4qi;{rbwW^U2O5vfyZ?THOec88P{Be;7fd#b-KT5@nSs!4i7gVL0j@c;&d&q?#&dNx>{P1E(_BDI7yWCxlt;zkB5sO*;2B9B&^FG?0aJ1_9~F0}a0lFXh@ZRu*?mxR-R2_JueP+<?|n_nMJ!RCD4@CZva)sGWAL6oIX0&_0dbEoz*rbh2wcSKKCT*S`vW?TH1csrQ^mTX#2rr&pwjsRV~Y|75G!Dl%6PoXg)S4_3v9~l%u!2t^#tZy;z5YAv+71HvBZo(oZN963mH{qjV`Lt~cu*P+}MjnR$W)x5H|DX7g$^0szz7H2^a7f~_5!u3<Zj#XQ>^Jc&W=Yx;Jpf*x%paxiS|Ewryj#B5VstTM#Hs5=7;k8bKla3A-%?>m7EP49KL97{OB6N`y9ctQJ7OE3kybX#)1_+EMDo@6`GMJ;5jgDQ#N`b@i6IJqD)~S9Mc!Q`wa}9`u^z(TE5DR)F8Ya~c?s^<P4mYlS;#?T``$>#g={Y7lOg_qI^r%!U-H%-enbbK6H<lt3+o~a9Z;fur4oTWcll)h(0&tY^?<0AK40Ovut{_!5ywB69bgerwRY)Le6qe_cBVCdieC`FU+sr*@je@Db~rR{=GDdL&|GY)g;x?#q30oek&W8Rb(UAER+D$Q=$_*upR-aGG0ca=0(+eQ&*cF)i@y1xFG$_PN#YjN6h7qF{4L!RGMnD#N_oitX_|j;$6L4hEHyK_c;{no>lR4AN~#&Ar(CD4Qh2}{!dmT8-}LvUfBXeZoXVYWOi}J8ftMEtlULR*e>?uVKJ`vCSyXU9?iEyF2R0##dcP#@O6@U<!Dd7{F<nrlIG16L?0vufnC6}Sp!Y3^qw}EtJ4fRw9dT#wA$U8iV}fkWe}M331?86c0}+Ro@xEV?4e8hW^I3uWJ4sx#$4;^aMA4WUxi_|PJUqG?y<X@!XY7-A@Sl1g(od$A8pGwRY?QUC!<=WBAA5-w6UwGm1LpzBO!z?W+pc%DZ1C%_h4@#@hvs(=J!@9fznTu+$2BuW2Te`?VE?c4kGd(^kV=WW&vxFWgm6aNuYP#*hxTD7@rEI#cw4HjU;Np7_)O;4s^7<d^n>{{*h1CdgoV776h&QzsSUcJvBn(C2GQpC9BmH6Tfb$a^VBtWVPFa9Oy<xgd~axwjNX~%o2~TrSZKlr(%%vpno;c}IXSDXCX=~m?Z8u9$d6&p)Q>SuqMHf9$d;!w;gcAwrZ)Ip3T1kg@3An)j>eFVTi)(*4sN#nTMt?tn_<4meA3SNV~;H6bh6e+91->S@~QtDxX0lhg5R#p!fEaDe+lEh+ApM!oPXHQY$bOw^#uLAD@wF&YXoj(eIn_5z;Iv9YT*nXrAU6ptA)0{cj@IBI02;3UdY_U8TkF3=+<hM@LVY$LD#Ed8qg1hqNU&XL;4wMc<cXo`~6I2;pYwgVJmVl=_}oBs;N1g@KDozNGnufjX>A1n$)sn@Ti%z1DO<&%%7lMPC$ihIUoa|{!ISmRuZ)^>ig`s`OT8%7E8#YUlxSbk=q}{Q<|e1^|%l5d-zfCDfq=IHR|i+h6+61NK!>Rz$P?TH?p|popFGLab9o(^7l$#_P2Jm!z_6-)t&5ysh}1D)Aw)k4?USH^HOT>%EdYPW%bVlTU38}agy{$R&kb8*l0>V9qR~_o=SeA#|T?#F%kl`L3%aI<R3&_%L+@$X`9WJsc3CR)0mhx-QPx*=wLRVJNq4c#XJKmo#$!7UxV{Mc+iiG9Z)fDzKwt6sz?svgu>v;h4gE=CG1aI(!@Lbw*}djb%M$Nzf1x!y6uHVdC5Q=b5lz3Q=G8fI#FmpXXKsxFygykX31{ZH9fKhr~6xzI(h#Kjh<p1=C?sLIybp`690JNJi#&9WerQSdCGt0&$?D)+RqdHC(`psskb|Ig#IE1_GL?_x%`d4`6i)i+?8jT?LtN)jwpNFrtu{i!NLAaD{boF9hS^UP>~s!GohW3f3DpUU=6EQk&M&x;rPw?bn;q(>Hft0f~{s=*uPw)I<T<PS=KtO{~o9#;!ZUa*460`hxNq;*Wq{RR+9_TYWmIadGd@EaZ#`Nu^b^9hWst5y<bV!vg?P@@{6o^x|&wyTj=(V{u?vRZvCJCWm2D$bi>#;`uvVQcE4QB+?6(X*;?3aovv^|-2FhGGN}7Z`PdS92GJd(3xxickZs#RG;v_j(&_y}_w^%fjmmNM1W=};iMHJi0$_So$YINCx4yK}t}E`t;`8N6pql;z&k#-XKDRf39C64!^vta8F)?<FL$AsIne-j3SF}2s?#~|pO#Bd(=$wP6{RNkeucBvjkX~OO^nv55=ZES7_Z!u)!uRt<1=}X?m-KvkKP<7<<o_`>aaUCmFKrQ$jD7BjzB#l0fZCz}?7U%D(tUoLF*9UO?2(5!?sHPSO_bne;EgnExS>-<2K1hxRruZCvSr%!ru~)6m0pnl^qJPT$1c1h#I8yoazSiMwgzmcq)VL^zVg3qmywH@_iZHgj#nS3DTVCbY|Z}w4*|HQ"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
