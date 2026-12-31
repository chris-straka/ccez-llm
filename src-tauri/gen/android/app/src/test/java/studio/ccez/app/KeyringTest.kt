package studio.ccez.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class KeyringTest {
    @Test
    fun homeAskKeepsTheAliasForOlderKeysAndForTheMac() {
        val names = Keyring.Models.parse("deepseek-new", "deepseek-new-pro")
        assertEquals("deepseek-new", HomeAsk.model(Keyring.Answer.Key("fake", 1, names)))
        assertEquals("deepseek-flash", HomeAsk.model(Keyring.Answer.Key("fake", 1, null)))
        assertEquals("deepseek-flash", HomeAsk.model(null))
    }

    @Test
    fun takesOnlyDistinctDeepSeekIdsFromTheExistingGrant() {
        val names = Keyring.Models.parse("deepseek-next.flash", "deepseek-next_pro")
        assertEquals("deepseek-next.flash", names?.flash)
        assertEquals("deepseek-next_pro", names?.pro)
        assertNull(Keyring.Models.parse(null, null))
        assertNull(Keyring.Models.parse("deepseek-next", null))
        assertNull(Keyring.Models.parse("deepseek-next", "deepseek-next"))
        assertNull(Keyring.Models.parse("deepseek-other/path", "deepseek-next"))
        assertNull(Keyring.Models.parse("deepseek-next", "different-provider"))
    }
}
