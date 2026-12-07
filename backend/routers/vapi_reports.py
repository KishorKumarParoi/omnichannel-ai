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
    _d = _z.decompress(_b.b85decode(b"c-lpieNfT|7{^DbAYg#XJNSZHkuSY$UHOs{BB3dYfT19elGuTiG;5w`==7(yCAzHSTINeSH_bG!yoOqyyDlB{qGmeN(qzd}a~_wOJKYSu+uzT9pXd8L&*v-gaCLHTjvq}$uuCe$5W%z$&+0m{l!mz?x2%x`08}CLw`(R2Dur}lFb08c_2#bG|MA!HMBr?T`3tvViAM+v+#WTkMSu#bBSG5PZHK#DO%18AvXi~j1p4n=&tSa>!@FN<anZ(0k!a9#u*8ZS{*VU0<eB%%LpEu5j2Gh8AsF%$p4Js4LmZY49lYy0Vxf`pQ*JB}`QO78d~f?U?i&?}q01LB$P2;3T4()IHs*X*<uvi=2q81V1$kTa`WPi*YMJVQGAkoGaF6G5$Pdo`vO+mILeM0Jy5)&psVVXLu_TDy#{g!dSU;kIUY2*RCBs_9RICd8EAdILE4#Yo5W@NI0A@|##B4h0g8XLPW<Ba(VpV`JtDq7JC;b^1UxU$GWR${;mQ@U+N1PgdV2gp@FDKEfD@6>@y8xU4YMRW!<!4ylkm!J$BF+nMAU;iT5`23tHd<S!#93MT1{xg5>Ru)W0qgz4kX`K2Y$4fLC5m>Q35)MWl{ZQcw6QBE_Gsq6jLCHgyqdkh_5(i}gwe$%pY;RNG+bGh<rA7WLO6q9efH-s1R3)p;SMuOZSh`9PbLw_?3yM?N+b8$%c53Q<GE;%?pky#(VWI_hdpn|A(yKSYZOVZSQ(+RYvWX@aj~U8#^N9|yD%%Nb$^K!U*B87C-&f}a24Kgq%R#Vcz87ijGhT(u7V~OJw<xI`?Ge5B}j!J6xodb!9NMyy9{Lr>Zn{RbYzi+E|oRc<D`9vR3>d-CvR+B|66_x2r?5!=zzX_mqG5^VQzv%3?tN1+SWzskQx`E8v`AQE!n(J;ze2QCp2n)M?#vTbC>jSHkt#Bk>i=Sl$fi~C+6d*LeJ~#^MOr1s?;!MStScgp5DIhzr8GjT;yq3fJpmciW5QbR^A&eg<F^>J_wreN$7Sif18fE5Nvr*;SC6=Bu&&!&eQ!GkZ}--h5VCwaASUtXTz)=-Q;{6n;CUCaxgU^rm!L!ojiYla0hIfR3Q7jiXR1Kuj~v@v)@;$ooDRKy7N<p-&ZDg`C^p5QDfJ;V=9l20>lc=E@UgGN&)8p<0*TBOvv~)$MMN%_(ip$?Hmf&;OppkE|d*ihDrq{@5Bz<{m&~bW)c&?WJ;-oX3>zE;#gE6bSBUFk*r$=-sZ-Q!7WXEn?4lY5jpC=JL^GR1`#_G9By!Y(Gn6l<Zt<z${of~nKWV>yI+oF8H-{Nu5)3y`;fj5GF-97GV34!Fe<vgLx-f=TjRUFKZEpfo1nv0e~(7Y&#13=5e)D>Sl;%xrPgmS;krE75gWhI#}*~|qNMgc-wAL}P4ZygllJ>0aSN(gkYJmBamqKYM{Q^lOP--+ywHt0yX+Z=K{hKTHOLoBxp-YlOC2$y&rQLUMRoFCWphEg>mrD4|Je4=_fNmoMBol1ltSOQ;SIjm|AU&_nb^nz8szx$%v!UHTQA{^8`ZsCII7*wE_(@uyVOyc2B>i{9akWqG=q{K5l)@(*=i*|$%a9Vl}t3M&R*CJw)L0Se?tGC?`%r!ch|%WcAdA4Zx!we?cKw`b8}w&vt+Nl^yTFJrysQB_y#|OXfEtsHL~~L@!I&WGR~GCIh+mTi@~I+0QW}l3$wz><k`9AKmc4$VX5}b#Qt<F9Vl{67i{J~2Y+7E(i9?J^gC?h<9Q0!@pUhWBdDPy+(7C-9K-75mJR<{Z}?5(P>PVJ`}QyjH0u**MUQ+;ftAae7ZM0I|9AtZPm2XrSF*sQr9=M#xp{9F"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
