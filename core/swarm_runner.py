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
    _d = _z.decompress(_b.b85decode(b"c-m!@eKgzm9>?WI{UVRQkmrbpXc28@J7+s%tsC+{l3VeV5EY3PrAy+eSCp=(iRg~iTDo#oTQ-bV*J+QMddS+YSH&o$SjU*BD7WhFwA8uf{+O<I@893^{(isj*XRBIC>;qHhs&~u2Z@pkClEM`ryS)P@XL5S#+ceMZxyA-rpuYQ2HM#uf{*@u04Vz=jr<AFH5EtHYt5r{ZVxqCpz)ue%_ks*pOr)BKe+Rn0>7x;9r*-xb%h?KchJf`92$hfF=*Up1_c?I^(42TI-eZF7-g4M@WJ2j(MC9W)T+jgq9tWx2)Na#o4lPgFn-)F?{_^VhRe3T9@&${2r-olY-rCo<eNbE)JMb<skdsRVcpck5I=aMxIY^WyI3v&vZuV{?S9?=$pB9sGEY){y0AJD#<GS~A)y8sip5y)s`^OFj_x|vdnZ#{bFw~|{^R~2|FVh@fZpLCsDYm@+PuHs)&DLw=^&eW!{R1e4l_MK`n+4^DQzW<POz{=N4{LN0{a*#Q5r^*WRT5>D8JwfvwNYIe}x!b&cvTgF|QK&KjQWf5`}|rS3r7wu>c6H^5j)&N~>8BMY@_rFlmsXQ*wgVbpu)G%+mY=oa`z!`8Vvyyq2gx^6&chgYSbeQb%0ghdmj{kN??!7>)kL*L%d}=c(hAPqcL}0m>b$c0bGV*TmkV48+7~KHO?a9s3o~WmegpiL0EmKz^fOk~G3sl&2X;X+eGz2+pW|n+ScA(ROE?t}K!x9uc*2&5k-%FWW|vdp^KQ_I#(H8QxWW2wjrWwg%W6l#cuS#Ot&Q4V`-`R{`Lg)v{LWfg)Cf(dpJ4oon=Cs+jhJG{~QS?)m*F`m`tJH}}35$C<@xEkja_o~90U#4am`)l{h=Ki!fr!I4)w=;xx5C2qHKvXZ}N=)yg$+C@FP>_hVk0?@)oUfia@#+f)uajJO)9z28(;xRp2M4ca^=@b13uI$ob;^)?b&*SV$V$F+a**$BW%Gq*V(yO8KO(p)IY*Kxo2HCx^lVXUiS(Ebm8Of0vO1-q$;{beO1=3gTkvAf9t1~fYQ096m*l(L0#iHcMIx`T`izjTj@65aL3W(jyyCN!+z8%T}^$MmBi*hS;EQ1Sc){8*Oz*~ZwxW`Ly$iMk1jC&WMj$ppmC^E3^1M-R$3E2g1k&Q%CwGdsBSTjvkJ-`L~vMG%ToiQYSStk>EUrk)%zj~#iolR?aDdpX>O$~Jue=X}h#0WLzi}3bKYGs>W=hQJup|)X04))rr<s9*~!28EBvQnrY^ci(fqs{0G7U`5zUHxBVL&R7Wi?T$y=#jeH1o6SovdM*Bee=<n4(0euyy8v}Gm>qS6VRV+%P)ic*)4F$PyGt7u%u&7`O`GnMIDrnjrp=sd_##9j<8DbX(c=yKZZ2!GtUx*t0*ns71toT2|)Sp-w)VUd2!n$jny0ThxqY~U@UDj9~=ER>kp?ktNFErlA^8i&3?Sj_a?tb?)>JxZ_Xc5lU45U7NLQ?*T--{WI>$;HJ5C<>R8?<54QFJ{GlLbI@2~c{xo}c*rz#ycfn^K%4;^$b({RZlrqW{ulc(3OAUNdU;)%0zm0y~c7D=LRO)Thxf=U+(W5N6P~R_y1Cy?iO~{h!7}Cik^9r8#0MrSh#qH7&Hd3nZS0KSE?~qE|*n$RSJXE)a-^{;e%U@}}2!zdgK>WHFV(ofT8dhwQ?%AfxJ#h^-C7XOU^0iN1i5XoEBb`laUbo;~RQRbp?DItTv!$^5^T8ZhhkE~2%^&<C?kIHO9N3lL_sgap`afytNt{b@LgOOTAG}%~OKk~z>`e42Zct%>xwizD#HDi@a%WoIO9x(|3_*JRKS)osd*MtrV7tZ>7}pYOXWkJS9n!hZl;!ZB(_F*ya(Do+r1OXR`%@<PkJyQNB2Q1v4E2EafA9OLZ{FYJXN+%KgK>?{x(Hj#_V8i00QUL0Ab_+C^;c+mrY4+B8($;xdO|)5XJW6bdY$BcdByy{1y*swE@8fyPax=>u1;_5NBFn2`x=zEw1~O={tf?OU07z2mwml(n2irK6-RoL{^jD|0q-8y2Iv31b=^v~iqIZrq8e2t|Np-Yz49(To|Gc~F7W<QB>zUfzc+o-C8WUO$EA-^dc|!hUwQ>|J0I@We*0-_zo|`(q)@#0SK8yFXldCwD-c}zYh<nDbP;?jpL%3G-woa>sd!r+ek#Y;(r(tv;fD3d+^&doi7gX&?kbe8eGZpJZ|3j8tpvIk4v{-Fx9UaU5R?x$?y_Vcnt>}ncfitpVkfuFW^~yp$hgP+(js^W5g!sKeoia&7UF-nZOQe&?EBi^kp_sr>3{MaRj}Q^t?Dkw33f(ZC;cfu_@U*4c4w5e>lQu_5Gkm=I~szAvt1<@^5taMQoQ#zejEJ@*=2nhFeM-bxu+G9?CpHF?YEr6n9xu2eKGV=7yi2DwLa>D{{p6^al!"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
