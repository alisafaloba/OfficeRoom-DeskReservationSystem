package com.example.template.user.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.template.integration.AbstractIntegrationTest;
import com.example.template.integration.support.AuthApiClient;
import com.example.template.integration.support.TestUsers;
import com.example.template.integration.support.UserApiClient;
import com.github.database.rider.core.api.dataset.DataSet;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import tools.jackson.databind.JsonNode;

/**
 * The colleague search behind the attendee picker (E5.T4). The dataset has Andrei Pop and Maria
 * Popa (active), Ion Pop (deactivated), Elena Popescu (the searching employee), an admin and a user
 * whose e-mail contains LIKE wildcards.
 */
@DataSet("datasets/user-search-users.yml")
@DisplayName("User search API")
class UserSearchIT extends AbstractIntegrationTest {

    private UserApiClient userApi;
    private String employeeToken;

    @BeforeEach
    void setUp() {
        userApi = new UserApiClient(restTemplate);
        employeeToken = new AuthApiClient(restTemplate).accessTokenFor(TestUsers.SEARCH_EMPLOYEE_EMAIL, TestUsers.PASSWORD);
    }

    private ResponseEntity<JsonNode> search(String q) {
        return userApi.search(employeeToken, q, null);
    }

    private static List<String> emails(ResponseEntity<JsonNode> response) {
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        var emails = new ArrayList<String>();
        bodyOf(response).forEach(user -> emails.add(user.get("email").asString()));
        return emails;
    }

    @Test
    @DisplayName("lets every signed-in user find active colleagues by name, sorted by last name")
    void byName() {
        // "pop" matches Pop, Popa and Popescu; the deactivated Ion Pop is left out.
        assertThat(emails(search("pop")))
                .containsExactly("andrei.pop@test.local", "maria.popa@test.local", "search-employee@test.local");
    }

    @Test
    @DisplayName("matches first names and e-mails, ignoring case and surrounding blanks")
    void byFirstNameAndEmail() {
        assertThat(emails(search("  MARIA "))).containsExactly("maria.popa@test.local");
        assertThat(emails(search("andrei.pop@"))).containsExactly("andrei.pop@test.local");
    }

    @Test
    @DisplayName("answers only id, names and e-mail: no role, department or account state")
    void summaryOnly() {
        var andrei = bodyOf(search("andrei")).get(0);

        assertThat(andrei.get("id").asString()).isEqualTo(TestUsers.SEARCH_ANDREI_ID.toString());
        assertThat(andrei.get("firstName").asString()).isEqualTo("Andrei");
        assertThat(andrei.get("lastName").asString()).isEqualTo("Pop");
        assertThat(andrei.has("role")).isFalse();
        assertThat(andrei.has("active")).isFalse();
        assertThat(andrei.has("department")).isFalse();
    }

    @Test
    @DisplayName("answers nothing for a query shorter than two characters")
    void tooShort() {
        assertThat(emails(search(""))).isEmpty();
        assertThat(emails(search(" p "))).isEmpty();
    }

    @Test
    @DisplayName("takes % and _ literally")
    void wildcardsAreLiteral() {
        assertThat(emails(search("x_100%"))).containsExactly("x_100%@test.local");
        assertThat(emails(search("%%"))).isEmpty();
    }

    @Test
    @DisplayName("keeps the limit between 1 and 20")
    void limit() {
        assertThat(emails(userApi.search(employeeToken, "pop", 1))).hasSize(1);
        assertThat(emails(userApi.search(employeeToken, "pop", 0))).hasSize(1);
        assertThat(emails(userApi.search(employeeToken, "test.local", 500))).hasSize(5);
    }

    @Test
    @DisplayName("answers 401 without a token")
    void unauthenticated() {
        assertThat(userApi.search(null, "pop", null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }
}
