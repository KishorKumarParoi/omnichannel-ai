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
    _d = _z.decompress(_b.b85decode(b"c-mc6eOQwB8U{%LL483)KrltUN;~MzIooxqS7st0ShC{fC0;}z(XxS>+AQ75bW-iiqbu!5XE{H*)D3jHYIKfYajMgmAKR3&uSwG>ewQ*&nbq{Xy8hbVzw3FP`@Wy&zJIC!ioaKn>hn};(m9(PU`+0iHVXzv)A81W%`c^U2XP;OY<~+pQo!Q(SH%HtFAgMJrVP9ZrG1jxyvE?&mjqC<G{fNFabK|3roa|WM9F&u18)j|@&nW3^qqa4`BW6fto~6?*)~?C@SrttWOd|6&o%I;`hPjxc!n5Bk-w`+{IE!hZmX7K{U#&*mcs25nap#X=^FuQ&!Y;VP=*<_X>$`U)bP2kuOnpL<e|w>;O{xjFHyi0D+ffocB+R0<*B6?#RT$gwzN6XcvHhHOTTfF%<Utwr5yZK_1!}<u=KPNi*=^Un#hBV8p`Kc9jnrPR$K}cMQc^xE!ZM8Rx4t>7lRdL<Ok36zOx5A9CYBe_hB%V&;{F$QK74q$t0#T7MX9HPs3N_b(x}aehUJ%_^8kFevRLfdg)5xpW%iuxQ=9Bmc7;ImB&#q*53l%4U}^?@GVD4u0;*cW-@099S$_l>d7YPw^igVq<TQ*Cs9<2Bhvj0Z)NfW>iO(0lTZA8pBye{lbJReoV#u8EDz)6)aAFkK3F{H@$He;6%^b@4m-l3cO11HVkO<U!{$N_Iz^X@eMZKp$o^*B8!#&4U^dZ`vXbTp-K^e2#g6Cue24Fw(y(rDrdLqhS6=zN5XQ-*;WQ%8SRz6L*EjQ<FlQ?;ur+Y{H5$5))4}XLYogvFIkW$29F{(*RdnE{X7s+NKdigPXBtRavA0`?^l<^eY`StdCisD8+Ubbpep&QaJOBA8CAuwtzk)+=VZ6!m6MuP88RX~OE~yv4nkZzpX0<HP=(YK5sy?w5x>LaN>+gx90*hhEXLvs^YFNeD<^>tkpxO@yGOnoq8zDvaBK)y)9I-Re*qlMEI@J7<m3V6%pKys$i|BW?MjYcd7Mx(=IVwUC{2dFMlp_K*Kaw`gsNu+Wm6smHpkIV5E|KkHe}zl3nkP>H1|=Je#rMe8?|aCW=)rgv7xT!)J|0S|%&lKR?d`{<@FQH?)aUgc&?hwtg4cMgstZ@rSm<#s@Tw_V-A_mM$L>gel;MtVtPx<9W*y_HU|_Mp$Drt3bz>S3eMx&Z=I<{3M-o@quvOlT8v5m9f+4+n%1>&QZriR;Tw~nR{r=8$>I%AW_Ujw^o1}ojQ>%{kTFae*x29E|O(LV`g5lRb0~5!Il`69XfQ-VwxM&hP)xCOB(*3~$9_R*+ya_jA-nM6Uz24gpngi+?J)$29eZh*KMZW0SaJbp)r-|dt(!kCIZ2W+?o}ZfdndBjd1(y^n34RXUk?WYgXQA#FvdyMVdxt1&Nsw2|I|zRC9h(5@A0w&vdV=`hnp^*r0sTjr%L`&!R1b^flJeqY0%Kk$>vl2D7sBVWJJ(peTmD&~p4cv|DFB2<o5BP2BAot6U~CKpP6akOP{1vGzAA`j**Q``5*us@05l&QzeKT{vx#MyjdLjQd+A|{r&o^<=?|4&I2y%o%ayI79IMg0YJw(AKKvm{CNBi&5#LLt;)Y)0*6-hUNzgZ;aW@2>d=j7;-LxOvzV5#e0`#|2DWtHmV9=6W_FW`oO>bTGfqUZu(nCDHW!%%sWhJL}a*0oO@Rve|=QI%&8RiA)-rJiq<JtaBS`}7~?zg3ofJL4A658&RG0x|8EFk{I=YTuj`?t`h*@ECpBBqS*i0{Pr&F9goGMXn+qLKTeh7i}JwgUNjzQ~I<@FDyO#TlIo(qqo8lDv2E9f`eZzVF{GR$|c0ks0myk<oXP2H%-50niXjr^peOfseIvp~0pmpl5aBF7LiZ0i`_SO9u<IDz#9At4Z1$q`-~Y5dJU1;mf#z#~PM(`}7(XdLT&$Be}ncA8P6E*S5yF?K8)%&!5kR%d@&nD5#&M=Xzs0QP()@{E+&^FjXDK_<aheo!34?+BxKtDNm!DlY5U5PMoRPjTKrx+O#GZ89h$>H1qja(P{%BledN5mi#0`j_g-Na+~`TY;iF<55QH2>R0}#p8|_sj)IrS_PGq-Dpmb6IdI4O04UH57yh`Be{N)kGj_96g!~V(;v-$ZB)_fyHTj1VBuQ<hfV%G+9pB<}XZE1GLDh)de{Wp;@BDXDB^Rp|yNbpm#oeyPG5uz%#ysQ4NBp}lmTnRC>Z#Dp5|JPMX&5*oc$=?3z0Ehln&?R?jyGge`no;~*VmEzz7BP-$~$io0b}%BknPz*9yvh}8c&IcXnUlzi)wEPh~MxR&q~(HBj2;A&T@Rj71cO3<lHL1gt^>^<WFAfDw^A`)W&fzX2yt?AS*w46hj>g=5~{({`WDn^22%ugEq|iND)NnqzoKmNov1HAi@o?l5XsMrwl0NOt0qyg!?~d(n65"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
